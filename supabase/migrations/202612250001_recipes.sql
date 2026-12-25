-- Curated recipes, written only with the secret key (npm run import:catalogue).
create table public.catalogue_recipes (
  id text primary key,
  recipe jsonb not null check (jsonb_typeof(recipe) = 'object')
);
alter table public.catalogue_recipes enable row level security;
revoke all on public.catalogue_recipes from anon, authenticated;
grant select on public.catalogue_recipes to authenticated;
grant select, insert, update, delete on public.catalogue_recipes to service_role;
create policy catalogue_read on public.catalogue_recipes for select to authenticated using (true);

-- Recipes sent in by users.
create table public.community_recipes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  -- Set to true in the Supabase dashboard to take a recipe down.
  hidden boolean not null default false,
  recipe jsonb not null check (jsonb_typeof(recipe) = 'object' and octet_length(recipe::text) <= 65536)
);
create index community_recipes_newest on public.community_recipes (created_at desc, id);
create index community_recipes_user on public.community_recipes (user_id);
alter table public.community_recipes enable row level security;

-- Users never see who sent a recipe in, and cannot set the sender, time or hidden flag.
revoke all on public.community_recipes from anon, authenticated;
grant select (id, created_at, recipe), insert (recipe), delete on public.community_recipes to authenticated;
grant select, insert, update, delete on public.community_recipes to service_role;
create policy community_read on public.community_recipes for select to authenticated using (not hidden);
create policy community_insert on public.community_recipes for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy community_delete_own on public.community_recipes for delete to authenticated
  using (user_id = (select auth.uid()));

-- At most 20 recipes per user per day. Counted apart from the recipes, so deleting one does not free a slot.
create table public.community_submissions (
  user_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now()
);
create index community_submissions_user on public.community_submissions (user_id, created_at);
alter table public.community_submissions enable row level security;
revoke all on public.community_submissions from anon, authenticated;

create function public.limit_community_submissions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Stops parallel requests from slipping past the count.
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  delete from public.community_submissions
    where user_id = new.user_id and created_at <= now() - interval '1 day';
  if (select count(*) from public.community_submissions where user_id = new.user_id) >= 20 then
    raise exception 'daily_submission_limit';
  end if;
  insert into public.community_submissions (user_id) values (new.user_id);
  return new;
end $$;
revoke all on function public.limit_community_submissions() from public, anon, authenticated;
create trigger community_submission_limit before insert on public.community_recipes
  for each row execute function public.limit_community_submissions();
