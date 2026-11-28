-- Vérification publique d'une attestation.
-- La fonction publique appelait app_private.verify_attestation avec les droits de l'appelant,
-- qui n'a pas accès au schéma app_private : tout appel échouait (42501).
-- Elle s'exécute désormais avec les droits de son propriétaire. Elle ne renvoie qu'une ligne,
-- pour un jeton exact ; le schéma privé et la table des attestations restent fermés.
alter function public.verify_attestation(uuid) security definer;
