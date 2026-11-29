// Fiche de formation : valeurs proposées, saisie, minimum demandé pour le catalogue.

export const SUMMARY_MAX = 200
export const COVER_MAX = 2 * 1024 * 1024
export const COVER_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
export const CATEGORIES = ['Management', 'Communication', 'Bureautique & numérique', 'Culture administrative', 'Préparation concours', 'Qualité de vie au travail']
export const LEVELS = ['Tous niveaux', 'Initiation', 'Approfondissement', 'Expertise']
export const MODALITIES = ['En ligne, à votre rythme', 'Classe virtuelle', 'Présentiel', 'Mixte (en ligne et présentiel)']

const TEXT = ['title', 'summary', 'description', 'objectives', 'target_audience', 'prerequisites', 'programme', 'validation_info', 'modality', 'category', 'level']
export const SHEET_COLUMNS = [...TEXT, 'duration_minutes', 'tags', 'thumbnail_path'].join(',')

// Puces, tirets et numéros saisis en début de ligne ; « 7 conseils » garde son nombre.
const MARK = /^\s*(?:[-–—*•·▪✔✅]+|\d{1,2}[.)](?=\s)|\d️?⃣)\s*/u
export const bulletLines = text => String(text ?? '').split('\n').map(l => l.replace(MARK, '').trim()).filter(Boolean)

export function formatDuration(total) {
  if (!total) return ''
  const h = Math.floor(total / 60), m = total % 60
  if (!h) return `${m} min`
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`
}

export function sheetValues(course) {
  const total = course?.duration_minutes
  return {
    ...Object.fromEntries(TEXT.map(k => [k, course?.[k] ?? ''])),
    hours: total ? String(Math.floor(total / 60)) : '',
    minutes: total ? String(total % 60) : '',
    tags: (course?.tags || []).join(', ')
  }
}

const whole = (value, max) => {
  const s = String(value ?? '').trim()
  if (!s) return 0
  return /^\d+$/.test(s) && Number(s) <= max ? Number(s) : null
}

export function sheetPayload(values) {
  const data = Object.fromEntries(TEXT.map(k => [k, String(values[k] ?? '').trim() || null]))
  if (!data.title) return { error: 'Saisissez un titre.' }
  if (data.summary && data.summary.length > SUMMARY_MAX) return { error: `L’accroche dépasse ${SUMMARY_MAX} caractères.` }
  const h = whole(values.hours, 2000), m = whole(values.minutes, 59)
  if (h === null || m === null) return { error: 'Durée : des heures entières et des minutes entre 0 et 59.' }
  data.duration_minutes = h * 60 + m || null
  data.tags = [...new Set(String(values.tags ?? '').split(',').map(t => t.trim()).filter(Boolean))]
  return { data }
}

const REQUIRED = [
  ['thumbnail_path', 'une image'], ['summary', 'une accroche'], ['description', 'une présentation'], ['objectives', 'des objectifs'],
  ['target_audience', 'un public visé'], ['duration_minutes', 'une durée'], ['modality', 'une modalité']
]
export const missingForCatalog = course => REQUIRED.filter(([k]) => !String(course?.[k] ?? '').trim()).map(([, label]) => label)

export function coverError(file) {
  if (!COVER_TYPES[file?.type]) return 'Image au format JPEG, PNG ou WebP.'
  if (!file.size) return 'Ce fichier est vide.'
  if (file.size > COVER_MAX) return 'L’image dépasse 2 Mo.'
  return null
}
export const coverPath = (courseId, type, name) => `${courseId}/${name}.${COVER_TYPES[type]}`
