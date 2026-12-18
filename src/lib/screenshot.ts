import { domToBlob, domToPng } from 'modern-screenshot';

export async function captureElementAsPng(
  element: HTMLElement,
  filename: string
): Promise<void> {
  const safeName = filename.endsWith('.png') ? filename : `${filename}.png`;
  const options = {
    scale: 2,
    backgroundColor: '#ffffff',
    filter: (node: Node) => {
      if (node instanceof HTMLElement && node.classList.contains('no-print')) {
        return false;
      }
      return true;
    },
  };

  try {
    const blob = await domToBlob(element, options);
    if (blob) {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.download = safeName;
      link.href = url;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return;
    }
  } catch (err) {
    console.warn('domToBlob fallback to domToPng:', err);
  }

  const dataUrl = await domToPng(element, options);
  const link = document.createElement('a');
  link.download = safeName;
  link.href = dataUrl;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function sanitizeFilename(name: string): string {
  return name
    .replace(/ä/gi, 'ae')
    .replace(/ö/gi, 'oe')
    .replace(/ü/gi, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/ç/gi, 'c')
    .replace(/ğ/gi, 'g')
    .replace(/ı/g, 'i')
    .replace(/ş/g, 's')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
}
