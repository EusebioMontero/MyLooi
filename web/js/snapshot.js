// Foto de una cara: recorte cuadrado de la imagen de la cámara, en espejo
// (como se ve uno en un selfie). Se usa en el formulario del nombre y como
// avatar en la lista de personas. Es pequeña (unos 8 KB) y solo se guarda
// en el navegador del móvil.

export const PHOTO_SIZE = 160;

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// Cuadrado alrededor de la cara (en píxeles del vídeo), algo más grande que
// ella y un poco subido para que salga el pelo. Nunca se sale de la imagen.
export function cropSquare(box, vw, vh) {
  const side = Math.min(Math.max(box.width, box.height) * 1.7, vw, vh);
  const cx = box.originX + box.width / 2;
  const cy = box.originY + box.height / 2 - box.height * 0.08;
  return {
    x: clamp(cx - side / 2, 0, vw - side),
    y: clamp(cy - side / 2, 0, vh - side),
    side,
  };
}

// Devuelve la foto como data URL JPEG, o null si no se puede
export function snapshot(video, box, size = PHOTO_SIZE, quality = 0.8) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh || !box) return null;
  const { x, y, side } = cropSquare(box, vw, vh);
  if (side < 24) return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  g.translate(size, 0);
  g.scale(-1, 1); // espejo
  g.drawImage(video, x, y, side, side, 0, 0, size, size);
  try {
    return canvas.toDataURL('image/jpeg', quality);
  } catch (err) {
    return null;
  }
}
