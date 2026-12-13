-- Secret du Pulse Chariow (whsec_…) propre à chaque boutique, chiffré comme la clé API.
alter table public.stores add column if not exists chariow_pulse_secret_encrypted text;
