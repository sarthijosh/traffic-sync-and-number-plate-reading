import { useEffect, useRef } from 'react';
import { applyPreprocessMode } from '@/src/lib/imagePreprocess';
import type { PreprocessMode } from '@/src/types/anpr';

interface PreprocessPreviewProps {
  imageUrl: string;
  mode: PreprocessMode;
  alt: string;
  className?: string;
}

export function PreprocessPreview({ imageUrl, mode, alt, className = '' }: PreprocessPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imageUrl) return;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      const w = Math.max(80, Math.min(360, img.naturalWidth || 200));
      const h = Math.max(32, Math.round(w * ((img.naturalHeight || 60) / (img.naturalWidth || 200))));
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, w, h);
      if (mode !== 'original') {
        const frame = ctx.getImageData(0, 0, w, h);
        const processed = applyPreprocessMode(frame, mode);
        ctx.putImageData(processed, 0, 0);
      }
    };
    img.src = imageUrl;
    return () => {
      cancelled = true;
    };
  }, [imageUrl, mode]);

  if (!imageUrl) {
    return (
      <div className={`flex items-center justify-center bg-[#0B0F14] border border-[#242E3A] rounded-md text-xs text-[#647182] ${className}`}>
        No crop cached
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      aria-label={alt}
      className={`w-full h-full object-contain bg-[#0B0F14] border border-[#242E3A] rounded-md ${className}`}
    />
  );
}
