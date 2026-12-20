insert into public.platform_settings (key, value, description)
values ('holiday_theme', '{"enabled": true}'::jsonb, 'Interrupteur admin : thème de Noël (rouge/blanc, flocons) actif ou non.')
on conflict (key) do nothing;
