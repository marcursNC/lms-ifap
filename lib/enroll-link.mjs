// Messages de l'inscription par lien.
const REFUSALS = {
  invalid_or_expired_link: 'Ce lien n’est plus valable : expiré, désactivé ou déjà utilisé au maximum.',
  learner_profile_not_found: 'Votre compte n’est rattaché à aucun employeur pour le moment. Contactez l’administrateur de votre organisation.',
  link_not_available_for_learner: 'Ce lien n’est pas ouvert à votre organisation, ou la période d’inscription est fermée.',
  enrollment_cancelled: 'Votre inscription à cette formation a été annulée. Contactez l’administrateur de votre organisation.',
  authentication_required: 'Connectez-vous pour utiliser ce lien.'
}

export function enrollLinkMessage(error) {
  if (REFUSALS[error?.message]) return REFUSALS[error.message]
  // P0001 : refus rédigé en français par une règle de la base
  if (error?.code === 'P0001') return error.message
  return 'L’inscription est momentanément impossible. Réessayez plus tard.'
}

export function enrollLinkSuccess(enrollment) {
  return enrollment?.status === 'pending'
    ? { title: 'Demande en attente', text: 'Votre demande d’inscription attend la validation de votre organisation.' }
    : { title: 'Vous êtes inscrit', text: 'Votre inscription a bien été enregistrée. Vous pouvez maintenant accéder à votre formation.' }
}
