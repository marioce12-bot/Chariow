insert into public.platform_settings (key, value, description)
values ('studio_availability', '{"paused": true}'::jsonb, 'Interrupteur admin : met en pause (true) ou réactive (false) les formats du Studio.')
on conflict (key) do nothing;
