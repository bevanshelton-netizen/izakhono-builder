-- IZAKHONO VIBE 20.0 video community tables.
-- Identity, sessions, media storage and safety review remain owned by CONNECTA's existing engine.
create table if not exists vibe_video_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references accounts(id) on delete cascade,
  media_id uuid not null unique references media_assets(id) on delete restrict,
  caption text not null default '' check (char_length(caption) <= 1200),
  visibility text not null default 'public' check (visibility in ('public','followers','private')),
  moderation_state text not null default 'review' check (moderation_state in ('review','allowed','blocked','removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists vibe_video_posts_feed_idx
  on vibe_video_posts (created_at desc)
  where moderation_state = 'allowed' and visibility = 'public';

create index if not exists vibe_video_posts_author_idx
  on vibe_video_posts (author_id, created_at desc);

create table if not exists vibe_video_likes (
  video_id uuid not null references vibe_video_posts(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (video_id, account_id)
);

create index if not exists vibe_video_likes_account_idx
  on vibe_video_likes (account_id, created_at desc);

create table if not exists vibe_video_comments (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references vibe_video_posts(id) on delete cascade,
  author_id uuid not null references accounts(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1200),
  moderation_state text not null default 'allowed' check (moderation_state in ('review','allowed','blocked','removed')),
  created_at timestamptz not null default now()
);

create index if not exists vibe_video_comments_video_idx
  on vibe_video_comments (video_id, created_at asc);
