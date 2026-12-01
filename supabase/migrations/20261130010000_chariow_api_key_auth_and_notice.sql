alter table public.stores
  add column if not exists chariow_api_key_encrypted text;

alter table public.profiles
  add column if not exists chariow_api_key_notice_seen_at timestamptz;

create index if not exists stores_chariow_store_id_idx
  on public.stores (chariow_store_id)
  where platform = 'chariow' and chariow_store_id is not null;

-- Unicité pour les nouvelles connexions REST par clé, sans toucher aux doublons
-- historiques OAuth (15 groupes observés, dont 5 partagés entre des comptes).
create unique index if not exists stores_chariow_api_key_store_id_uidx
  on public.stores (chariow_store_id)
  where platform = 'chariow'
    and chariow_store_id is not null
    and chariow_api_key_encrypted is not null
    and is_active = true;

-- Les anciens jetons OAuth/MCP ne peuvent plus être présentés comme des
-- connexions fonctionnelles. Les lignes et les ventes existantes sont conservées.
update public.stores
set connection_status = 'expired',
    connection_error = 'Reconnecte ta boutique avec une nouvelle clé',
    updated_at = now()
where platform = 'chariow'
  and is_active = true
  and connection_status = 'connected'
  and chariow_api_key_encrypted is null;

-- Le bandeau est conservé actif pendant le déploiement et annonce le nouveau
-- parcours par clé API au lieu de l’indisponibilité OAuth.
update public.platform_settings
set value = coalesce(value, '{}'::jsonb) || jsonb_build_object(
      'enabled', true,
      'message_fr', 'Nouvelle méthode de connexion Chariow : connecte ta boutique avec ta clé API en 1 minute.',
      'message_en', 'New Chariow connection method: connect your store with your API key in 1 minute.'
    ),
    updated_at = now()
where key = 'maintenance_notice';
