import { TASK_STATUS_STYLES, VALIDATION_LIMITS, WorkOrder } from '../types/embroidery';
import { calculateRemainingPcs } from './workOrderService';

/**
 * Compresses an uploaded image file onto an HTML5 Canvas into a lightweight Base64 JPEG
 * guaranteed to fit well below Firestore's document size and blueprint limits.
 */
export async function compressImageToBase64(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('File yang dipilih harus berupa gambar (JPG, PNG, atau WebP).');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Format gambar tidak dapat diproses.'));
    image.src = dataUrl;
  });

  const maxDim = 760;
  let width = img.width;
  let height = img.height;

  if (width > maxDim || height > maxDim) {
    if (width >= height) {
      height = Math.round((height * maxDim) / width);
      width = maxDim;
    } else {
      width = Math.round((width * maxDim) / height);
      height = maxDim;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung kompresi gambar.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  // Adaptive compression to stay safely below 280KB Base64 string
  const safeMaxChars = Math.min(280000, VALIDATION_LIMITS.designImageMax);
  const qualities = [0.76, 0.62, 0.48, 0.35];
  let result = canvas.toDataURL('image/jpeg', 0.76);

  for (const q of qualities) {
    result = canvas.toDataURL('image/jpeg', q);
    if (result.length <= safeMaxChars) {
      return result;
    }
  }

  // Final resize fallback if image is unusually complex
  canvas.width = Math.max(1, Math.round(canvas.width * 0.65));
  canvas.height = Math.max(1, Math.round(canvas.height * 0.65));
  const ctx2 = canvas.getContext('2d');
  if (ctx2) {
    ctx2.fillStyle = '#FFFFFF';
    ctx2.fillRect(0, 0, canvas.width, canvas.height);
    ctx2.drawImage(img, 0, 0, canvas.width, canvas.height);
    result = canvas.toDataURL('image/jpeg', 0.5);
  }

  if (result.length > VALIDATION_LIMITS.designImageMax) {
    throw new Error('Ukuran gambar terlalu besar setelah dikompres. Gunakan gambar lebih kecil.');
  }

  return result;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportWorkOrdersToCsv(orders: WorkOrder[], scopeLabel: string): void {
  const headers = [
    'No. SPK',
    'Nama SPK',
    'Cabang',
    'Status SPK',
    'Prioritas',
    'Deadline',
    'Target Qty (pcs)',
    'Sisa Est. (pcs)',
    'Progress (%)',
    'Status File DST',
    'Kendala / Hold',
    'Alasan Kendala',
    'Jenis Bordir',
    'Jarak Bordir',
    'Kode Benang',
    'Rincian Titik Bordir',
  ];

  const rows = orders.map((order) => {
    const pointDetails = order.points
      .map((pt) => {
        const statusLabel = TASK_STATUS_STYLES[pt.status]?.label ?? pt.status;
        return `${pt.name}: ${pt.doneQty}/${pt.targetQty} (${statusLabel})`;
      })
      .join(' | ');

    return [
      order.noSpk,
      order.namaSpk,
      order.branch,
      order.status === 'completed' ? 'Selesai (Arsip)' : 'Aktif',
      order.priority,
      order.deadline,
      order.targetQty,
      calculateRemainingPcs(order),
      `${order.progressPercent}%`,
      order.dstStatus,
      order.isHold ? 'Ya (Hold)' : 'Normal',
      order.holdReason || '-',
      order.jenisBordir,
      order.jarakBordir || '-',
      order.kodeBenang || '-',
      pointDetails,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  // Add UTF-8 BOM so Microsoft Excel reads Indonesian characters cleanly
  const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const today = new Date().toISOString().slice(0, 10);
  const safeScope = scopeLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `laporan-spk-${safeScope}-${today}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
