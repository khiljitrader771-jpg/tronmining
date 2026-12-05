import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

interface QrCodeCanvasProps {
  value: string;
  size?: number;
}

export function QrCodeCanvas({ value, size = 164 }: QrCodeCanvasProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="rounded-lg bg-white border border-slate-200 flex items-center justify-center text-xs text-slate-400"
      >
        Generating QR
      </div>
    );
  }

  return (
    <div className="inline-block p-2.5 bg-white rounded-lg border border-slate-200 dark:border-slate-700">
      <img
        src={dataUrl}
        alt={`TRC20 QR code for ${value}`}
        width={size}
        height={size}
        className="block rounded-sm"
      />
    </div>
  );
}
