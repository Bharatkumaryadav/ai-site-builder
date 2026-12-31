import { useEffect, useRef } from 'react'
import { Loader2Icon } from 'lucide-react'
import LoaderSteps from './LoaderSteps'

interface LivePreviewProps {
    rawCode: string;
    widthClass: string;
}

// The AI sometimes wraps the page in markdown fences, keep only the HTML document
const extractHtml = (raw: string) => {
    const start = raw.search(/<!doctype html|<html/i)
    if(start === -1) return ''
    const end = raw.toLowerCase().indexOf('</html>', start)
    return raw.slice(start, end === -1 ? undefined : end + '</html>'.length)
}

// Shows the website while the AI is still writing it. New HTML is written into the open
// iframe document, so the browser renders it piece by piece without reloading the page.
const LivePreview = ({rawCode, widthClass}: LivePreviewProps) => {

    const iframeRef = useRef<HTMLIFrameElement>(null)
    const writtenRef = useRef(0)
    const followRef = useRef(true)

    const html = extractHtml(rawCode)
    const hasContent = /<body[^>]*>\s*\S/i.test(html)

    useEffect(()=>{
        const win = iframeRef.current?.contentWindow
        const doc = iframeRef.current?.contentDocument
        if(!win || !doc || html.length <= writtenRef.current) return

        if(writtenRef.current === 0){
            doc.open()
            // Stop following the new content once the user scrolls by themselves
            const stopFollowing = ()=>{ followRef.current = false }
            win.addEventListener('wheel', stopFollowing, {passive: true})
            win.addEventListener('touchmove', stopFollowing, {passive: true})
        }
        doc.write(html.slice(writtenRef.current))
        writtenRef.current = html.length

        if(followRef.current){
            win.scrollTo({top: doc.documentElement?.scrollHeight ?? 0, behavior: 'smooth'})
        }
    },[html])

  return (
    <>
      <iframe ref={iframeRef} title='Live website preview' className={`h-full max-sm:w-full ${widthClass} mx-auto transition-all ${hasContent ? 'bg-white' : 'invisible'}`}/>
      {hasContent ? (
        <div className='absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-2 px-4 py-2 rounded-full bg-gray-900/90 border border-gray-700 text-xs text-white shadow-lg pointer-events-none'>
            <Loader2Icon className='size-4 animate-spin text-indigo-400'/>
            Building your website live… {(html.length / 1024).toFixed(1)} KB
        </div>
      ) : (
        <div className='absolute inset-0'>
            <LoaderSteps />
        </div>
      )}
    </>
  )
}

export default LivePreview
