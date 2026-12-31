import type { Response } from 'express';
import openai from '../configs/openai.js';
import prisma from './prisma.js';

export const GENERATION_COST = 5;

// Tried in order: if the first model is busy or unavailable, OpenRouter uses the next one.
// Override without touching code: AI_MODELS=model-a,model-b (OpenRouter allows at most 3)
const DEFAULT_MODELS = 'particle-ai/particle-1:free,nvidia/nemotron-3.5-lightning:free,google/gemma-4-31b-it:free';
const getModels = () =>
    (process.env.AI_MODELS || DEFAULT_MODELS).split(',').map((m) => m.trim()).filter(Boolean).slice(0, 3);

const STALL_TIMEOUT = 60_000; // give up when the AI sends nothing for this long
const FLUSH_INTERVAL = 80; // group tiny AI chunks before sending them to the browser

type StreamEvent =
    | { type: 'snapshot'; code: string }
    | { type: 'chunk'; text: string }
    | { type: 'done' }
    | { type: 'failed'; message: string }
    | { type: 'idle' };

interface Job {
    code: string;
    pending: string;
    flushTimer?: NodeJS.Timeout;
    listeners: Set<Response>;
}

// Generations currently running in this server process, by project id
const jobs = new Map<string, Job>();

const send = (res: Response, event: StreamEvent) => res.write(`data: ${JSON.stringify(event)}\n\n`);

const flush = (job: Job) => {
    clearTimeout(job.flushTimer);
    job.flushTimer = undefined;
    if (!job.pending) return;
    const text = job.pending;
    job.pending = '';
    job.code += text;
    job.listeners.forEach((res) => send(res, { type: 'chunk', text }));
};

const finish = (projectId: string, job: Job, event: StreamEvent) => {
    clearTimeout(job.flushTimer);
    jobs.delete(projectId);
    job.listeners.forEach((res) => {
        send(res, event);
        res.end();
    });
};

// Keep only the HTML document, dropping markdown fences or text around it
const extractHtml = (raw: string) => {
    const start = raw.search(/<!doctype html|<html/i);
    const end = raw.toLowerCase().lastIndexOf('</html>');
    return start === -1 || end < start ? '' : raw.slice(start, end + '</html>'.length);
};

export const isGenerating = (projectId: string) => jobs.has(projectId);

// Send the code of a running generation to the browser as it is written (Server-Sent Events)
export const subscribe = (projectId: string, res: Response) => {
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
    });

    const job = jobs.get(projectId);
    if (!job) {
        send(res, { type: 'idle' });
        res.end();
        return;
    }

    send(res, { type: 'snapshot', code: job.code });
    job.listeners.add(res);
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 15_000);
    res.on('close', () => {
        clearInterval(heartbeat);
        job.listeners.delete(res);
    });
};

const streamCode = async (job: Job, system: string, user: string) => {
    const controller = new AbortController();
    let stallTimer: NodeJS.Timeout | undefined;
    const resetStallTimer = () => {
        clearTimeout(stallTimer);
        stallTimer = setTimeout(() => controller.abort(), STALL_TIMEOUT);
    };

    try {
        resetStallTimer();
        const models = getModels();
        // `models` and `reasoning` are OpenRouter additions to the OpenAI API.
        // Reasoning is off so that the HTML starts arriving straight away.
        const params = {
            model: models[0],
            models,
            reasoning: { enabled: false },
            stream: true as const,
            messages: [
                { role: 'system' as const, content: system },
                { role: 'user' as const, content: user },
            ],
        };
        const stream = await openai.chat.completions.create(params, { signal: controller.signal });

        for await (const chunk of stream) {
            resetStallTimer();
            const text = chunk.choices[0]?.delta?.content;
            if (!text) continue;
            job.pending += text;
            job.flushTimer ??= setTimeout(() => flush(job), FLUSH_INTERVAL);
        }
        // The SDK ends the loop quietly on abort instead of throwing
        if (controller.signal.aborted) throw new Error('The AI stopped responding');
        flush(job);
    } finally {
        clearTimeout(stallTimer);
    }
};

interface GenerationOptions {
    projectId: string;
    userId: string;
    system: string;
    prompt: string;
    description: string;
    successMessage: string;
}

/**
 * Charges the user and generates the website in the background.
 * Returns false if this project is already being generated.
 */
export const startGeneration = async (options: GenerationOptions) => {
    const { projectId, userId } = options;
    if (jobs.has(projectId)) return false;

    const job: Job = { code: '', pending: '', listeners: new Set() };
    jobs.set(projectId, job);

    try {
        await prisma.user.update({
            where: { id: userId },
            data: { credits: { decrement: GENERATION_COST } },
        });
    } catch (error) {
        jobs.delete(projectId);
        throw error;
    }

    void runGeneration(job, options);
    return true;
};

const runGeneration = async (job: Job, options: GenerationOptions) => {
    const { projectId, userId, system, prompt, description, successMessage } = options;
    try {
        await streamCode(job, system, prompt);

        const code = extractHtml(job.code);
        if (!code) throw new Error('The AI returned an incomplete page');

        await prisma.$transaction(async (tx) => {
            const version = await tx.version.create({ data: { code, description, projectId } });
            await tx.websiteProject.update({
                where: { id: projectId },
                data: { current_code: code, current_version_index: version.id },
            });
            await tx.conversation.create({
                data: { role: 'assistant', content: successMessage, projectId },
            });
        });
        finish(projectId, job, { type: 'done' });
    } catch (error: any) {
        console.log('Website generation failed:', error.status || '', error.message);
        const message =
            error.status === 429
                ? 'The AI is busy or its daily limit is reached. Your credits were refunded, please try again later.'
                : 'Unable to generate the website. Your credits were refunded, please try again.';
        try {
            await prisma.user.update({
                where: { id: userId },
                data: { credits: { increment: GENERATION_COST } },
            });
            await prisma.conversation.create({ data: { role: 'assistant', content: message, projectId } });
        } catch (dbError: any) {
            console.log('Could not record the failed generation:', dbError.message);
        }
        finish(projectId, job, { type: 'failed', message });
    }
};

const HTML_RULES = `
- Output ONLY one complete HTML document, starting with <!DOCTYPE html> and ending with </html>. No markdown, code fences, comments or explanations.
- Use Tailwind CSS utility classes for ALL styling, with this EXACT script in the <head>: <script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script>
- Put all JavaScript in one <script> tag just before </body>.
- The page is shown to the user WHILE you write it: write sections in order from top to bottom, and never hide content until JavaScript runs (no opacity-0 or scroll-reveal starting states).`;

export const startInitialGeneration = (project: { id: string; initial_prompt: string }, userId: string) =>
    startGeneration({
        projectId: project.id,
        userId,
        description: 'Initial version',
        successMessage: "I've created your website! You can now preview it and request any changes.",
        prompt: project.initial_prompt,
        system: `You are an expert web designer and developer. Create a production-ready, single-page website for the user's request. If the request is short, decide on fitting sections, realistic copy, a colour scheme and typography yourself.

REQUIREMENTS:${HTML_RULES}
- Speed matters: use 5 to 6 focused sections and about 250 to 300 lines of HTML in total. Avoid long inline SVGs and repeated markup.
- Modern, beautiful design with great UX, gradients, hover effects and transitions.
- Fully responsive using sm:, md:, lg: and xl: classes.
- Working interactions (mobile menu, forms, buttons).
- Include the necessary meta tags. Use Google Fonts if they help the design.
- Use placeholder images from https://placehold.co/600x400`,
    });

export const startRevision = (project: { id: string; current_code: string | null }, userId: string, message: string) =>
    startGeneration({
        projectId: project.id,
        userId,
        description: 'changes made',
        successMessage: "I've made the changes to your website! You can now preview it",
        prompt: `Here is the current website code:\n${project.current_code}\n\nThe user wants this change: "${message}"`,
        system: `You are an expert web developer. Apply the user's requested change to their website and return the complete updated page. Keep everything they did not ask to change.

REQUIREMENTS:${HTML_RULES}`,
    });
