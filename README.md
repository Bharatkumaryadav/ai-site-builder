# AI Site Builder

Describe a website in plain words and watch AI build it live on your screen. Then ask for changes, edit elements, download the code or publish your site.

## Features

- **Live website building:** see the page appear section by section as the AI writes it
- **Change requests by chat:** ask for edits in plain language
- **Visual editor:** select an element in the preview and edit it
- **Version history:** roll back to an earlier version
- **Responsive preview:** phone, tablet and desktop sizes
- **Download and publish:** get the HTML file or share your site in the community
- **User accounts:** email and password sign-in
- **Credits:** new users get 20 credits, each generation costs 5, and more can be bought with Stripe

## Tech Stack

| Part | Technologies |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, React Router |
| Backend | Node.js, Express 5, TypeScript |
| Database | PostgreSQL (Neon), Prisma 7 |
| Authentication | Better Auth |
| AI | OpenRouter |
| Payments | Stripe |

## Getting Started

### Requirements

- Node.js 20.19 or newer
- A PostgreSQL database, such as [Neon](https://neon.tech)
- An [OpenRouter](https://openrouter.ai) API key
- A [Stripe](https://stripe.com) account, for payments

### 1. Clone the project

```bash
git clone https://github.com/YOUR-USERNAME/site-builder.git
cd site-builder
```

### 2. Add environment variables

Create `server/.env`:

```env
NODE_ENV=development
TRUSTED_ORIGINS=http://localhost:5173

DATABASE_URL=your_postgresql_url

BETTER_AUTH_SECRET=your_long_random_secret
BETTER_AUTH_URL=http://localhost:3000

AI_API_KEY=your_openrouter_api_key

STRIPE_SECRET_KEY=your_stripe_secret_key
STRIPE_WEBHOOK_SECRET=your_stripe_webhook_secret

# Optional: up to 3 OpenRouter models, separated by commas
# AI_MODELS=model-one,model-two
```

Create `client/.env`:

```env
VITE_BASEURL=http://localhost:3000
```

### 3. Start the server

```bash
cd server
npm install
npx prisma migrate deploy
npm run server
```

The server runs at http://localhost:3000

### 4. Start the client

Open a second terminal in the `site-builder` folder:

```bash
cd client
npm install
npm run dev
```

Open http://localhost:5173 in your browser.

## Project Structure

```text
site-builder/
├── client/              # React frontend
│   └── src/
│       ├── components/  # Preview, sidebar, editor and more
│       ├── pages/       # App pages
│       └── configs/     # API setup
└── server/              # Express backend
    ├── controllers/     # Request handlers
    ├── lib/             # Auth, database and AI generation
    ├── prisma/          # Database schema and migrations
    └── routes/          # API routes
```

## Notes

- Keep Prisma on version 7. This project does not support Prisma 8.
- Live building needs a server that stays running, so serverless hosting may stop a build before it finishes.
- Free AI models have usage limits.
- Never commit your `.env` files.
