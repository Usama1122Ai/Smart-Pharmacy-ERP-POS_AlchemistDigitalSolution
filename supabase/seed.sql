-- Starter categories only. Safe to re-run.
insert into public.categories (name, description, sort_order)
values
  ('Tablets', 'Tablet medicines', 10),
  ('Capsules', 'Capsule medicines', 20),
  ('Syrups', 'Liquid oral medicines', 30),
  ('Injections', 'Injectable medicines', 40),
  ('Drops', 'Eye, ear and oral drops', 50),
  ('Ointments', 'Creams, gels and ointments', 60),
  ('Surgical & Medical Devices', 'Medical devices and supplies', 70),
  ('Nutraceuticals', 'Vitamins and nutritional products', 80)
on conflict (name) do nothing;
