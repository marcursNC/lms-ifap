// Document PDF d'une attestation (A4 paysage), produit à la demande : rien n'est stocké.
import { PDFDocument, rgb } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'

const W = 841.89, H = 595.28, MAX = W - 160
const BLUE = rgb(0.07, 0.23, 0.36), ACCENT = rgb(0.07, 0.41, 0.65), GREY = rgb(0.36, 0.42, 0.49)

function wrap(text, font, size, width) {
  const lines = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (line && font.widthOfTextAtSize(next, size) > width) { lines.push(line); line = word }
    else line = next
  }
  return lines.concat(line)
}

export async function buildAttestationPdf(data, fonts) {
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const regular = await pdf.embedFont(fonts.regular)
  const bold = await pdf.embedFont(fonts.bold)
  pdf.setTitle(`Attestation ${data.certificateNumber}`)
  pdf.setAuthor(data.issuerName)
  pdf.setLanguage('fr-FR')
  const page = pdf.addPage([W, H])
  page.drawRectangle({ x: 24, y: 24, width: W - 48, height: H - 48, borderColor: BLUE, borderWidth: 2 })
  page.drawRectangle({ x: 32, y: 32, width: W - 64, height: H - 64, borderColor: ACCENT, borderWidth: 0.6 })

  // Texte centré, réduit tant qu'il dépasse le nombre de lignes voulu.
  let y = H - 90
  const write = (text, { font = regular, size = 13, color = GREY, gap = 14, lines = 2 } = {}) => {
    let s = size, rows = wrap(text, font, s, MAX)
    while (s > 9 && (rows.length > lines || rows.some(r => font.widthOfTextAtSize(r, s) > MAX))) rows = wrap(text, font, --s, MAX)
    for (const r of rows) {
      page.drawText(r, { x: (W - font.widthOfTextAtSize(r, s)) / 2, y, size: s, font, color })
      y -= s * 1.3
    }
    y -= gap
  }

  write(data.issuerName, { font: bold, size: 20, color: ACCENT, gap: 24 })
  write('Attestation de suivi de formation', { font: bold, size: 28, color: BLUE, gap: 28 })
  write(`${data.issuerName} atteste que`, { gap: 10 })
  write(data.learnerName, { font: bold, size: 24, color: BLUE, gap: 12 })
  write('a terminé la formation', { gap: 10 })
  write(data.courseTitle, { font: bold, size: 18, color: ACCENT, lines: 4, gap: 16 })
  write([data.completedOn && `Date de fin : ${data.completedOn}`, data.duration && `Durée : ${data.duration}`].filter(Boolean).join('   ·   '), { size: 12 })

  y = 112
  write(`Attestation n° ${data.certificateNumber}, délivrée le ${data.issuedOn}`, { font: bold, size: 11, color: BLUE, gap: 6 })
  write('Document délivré électroniquement. Son authenticité se vérifie à l’adresse :', { size: 10, gap: 2 })
  write(data.verifyUrl, { size: 10, color: ACCENT, lines: 1 })
  return pdf.save()
}
