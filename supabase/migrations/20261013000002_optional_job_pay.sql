-- Pay is optional on job adverts. A null salary means the employer chose not
-- to list pay; it is omitted from the advert and treated as unknown in matching.

alter table public.jobs alter column salary drop not null;
