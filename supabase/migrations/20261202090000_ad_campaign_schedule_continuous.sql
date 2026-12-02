-- Lancement programmé et diffusion continue (Meta), comme dans le gestionnaire de publicités.
-- start_at : début programmé (null = lancement immédiat au clic sur « Lancer »).
-- is_continuous : diffusion sans date de fin ; duration_days reste renseigné (valeur de référence pour l'estimation du budget).
alter table public.ad_campaigns
  add column if not exists start_at timestamptz,
  add column if not exists is_continuous boolean not null default false;

comment on column public.ad_campaigns.start_at is
  'Début de diffusion programmé (Meta). Null = lancement immédiat.';
comment on column public.ad_campaigns.is_continuous is
  'Diffusion continue : aucune date de fin envoyée à Meta. duration_days n’est alors qu’une référence pour l’estimation du budget.';
