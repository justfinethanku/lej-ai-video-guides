create table guides (
  slug text primary key,
  position int not null,
  title text not null,
  summary text not null,
  video_path text,
  captions_path text,
  poster_path text,
  video_seconds int,
  body_md text not null default '',
  as_of date not null,
  version int not null default 1,
  hidden boolean not null default false,
  updated_by text not null,
  updated_at timestamptz not null default now()
);
alter table guides enable row level security;
create policy service_role_all on guides for all to service_role using (true) with check (true);

insert into storage.buckets (id, name, public, file_size_limit)
values ('guides', 'guides', false, 1073741824)
on conflict (id) do nothing;
