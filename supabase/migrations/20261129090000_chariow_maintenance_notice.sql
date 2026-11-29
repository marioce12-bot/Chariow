insert into public.platform_settings (key, value, description)
values (
  'maintenance_notice',
  $$
    {
      "enabled": true,
      "message_fr": "Mise à jour en cours : la connexion des boutiques Chariow est momentanément indisponible. Tes données sont en sécurité et le reste de Vendeo fonctionne normalement. Nous te prévenons dès que c'est rétabli.",
      "message_en": "Update in progress: connecting Chariow stores is temporarily unavailable. Your data is safe and the rest of Vendeo works normally. We'll let you know as soon as it's back."
    }
  $$::jsonb,
  'Bandeau public d’information sur la maintenance Chariow.'
)
on conflict (key) do nothing;
