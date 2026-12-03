// Só o que usamos do jsPDF (o projeto tem dois pacotes de tipos dele).
interface PdfDoc {
  internal: { pageSize: { getWidth(): number } }
  addImage(data: string, format: string, x: number, y: number, w: number, h: number): unknown
}

// Logo com as moedinhas, proporção 900x458.
const LOGO_SRC = '/brand/logo-coins.png'
const LOGO_RATIO = 458 / 900

let cached: Promise<string | null> | null = null

function loadLogo(): Promise<string | null> {
  if (!cached) {
    cached = fetch(LOGO_SRC)
      .then(response => (response.ok ? response.blob() : null))
      .then(blob => blob && new Promise<string | null>(resolve => {
        const reader = new FileReader()
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
        reader.onerror = () => resolve(null)
        reader.readAsDataURL(blob)
      }))
      .catch(() => null)
  }
  return cached
}

/** Põe a logo do Cash.exe no canto de cima à direita do PDF. Se não carregar, o PDF sai sem ela. */
export async function addBrandLogo(doc: PdfDoc, width = 34) {
  const data = await loadLogo()
  if (!data) return
  const pageWidth = doc.internal.pageSize.getWidth()
  try {
    doc.addImage(data, 'PNG', pageWidth - 15 - width, 5, width, width * LOGO_RATIO)
  } catch {
    // sem logo, segue o PDF normal
  }
}
