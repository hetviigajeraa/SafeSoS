-- Reference rows that are safe in every environment. Demo places, crews and accounts are seeded by
-- `npm run db:seed` instead, because their outlines are computed and must be marked as simulated.
insert into public.dataset_sources(name, publisher, homepage, licence) values
  ('data.gov.in','India Meteorological Department, Ministry of Earth Sciences','https://www.data.gov.in/catalog/rainfall-india','NDSAP / Government Open Data License'),
  ('Open-Meteo','Open-Meteo, using ECMWF ERA5','https://open-meteo.com','CC BY 4.0')
on conflict (name) do nothing;