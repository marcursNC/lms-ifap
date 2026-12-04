import Link from './TenantLink'
import { CoverImage } from './CourseCover'
import { formatDuration } from '../lib/course-sheet.mjs'

export const initials = title => (title || 'Formation').split(/\s+/).slice(0, 2).map(x => x[0]).join('').toUpperCase()
export const teaser = course => course.summary || course.description || 'Développez une compétence directement mobilisable dans votre activité professionnelle.'

// Carte du catalogue, reprise telle quelle par l'aperçu de l'éditeur (sans lien).
export default function CourseCard({ course, image, href, featured, index = 0 }) {
  const Tag = href ? Link : 'div'
  return (
    <Tag {...(href ? { href } : {})} className={featured ? 'catalog-card featured-card' : 'catalog-card'}>
      <div className={`catalog-art art-${index % 4}`}>
        {image ? <CoverImage url={image} /> : <span>{initials(course.title)}</span>}
        {course.featured && <b>À la une</b>}<i>→</i>
      </div>
      <div className="catalog-card-body">
        <div className="course-meta">{course.category || 'FORMATION'}{course.level ? ` · ${course.level}` : ''}</div>
        <h3>{course.title || 'Titre de la formation'}</h3>
        <p>{teaser(course)}</p>
        <div className="tag-row">{(course.tags || []).slice(0, 3).map(t => <span key={t}>{t}</span>)}</div>
        <div className="course-footer"><span>{formatDuration(course.duration_minutes) || 'Durée variable'} · {course.modality || 'À distance'}</span><strong>Découvrir →</strong></div>
      </div>
    </Tag>
  )
}
