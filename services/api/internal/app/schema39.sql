CREATE TABLE school_resources (
  id         text PRIMARY KEY,
  category   text NOT NULL CHECK (category IN ('contest_news', 'pools_districts', 'coach_team', 'forum_articles')),
  title      text NOT NULL,
  summary    text NOT NULL DEFAULT '',
  body       text NOT NULL DEFAULT '',
  url        text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  active     boolean NOT NULL DEFAULT true,
  version    integer NOT NULL DEFAULT 1,
  updated_by text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX school_resources_category_idx ON school_resources (category, sort_order, id);

INSERT INTO school_resources (id, category, title, summary, body, url, sort_order, active) VALUES
  (
    'dikwing-contest-1',
    'contest_news',
    'HKGSA Age Group & Short/Long Course Championships · 泳總分齡賽及長短池錦標賽',
    'Latest competition calendar, qualifying times, and Dik Wing team results for HKGSA age-group meets.',
    'Check upcoming Hong Kong China Swimming Association (HKGSA) Division 1–3 age group meets, short-course and long-course championships, and club entry deadlines. Swimmers aiming for squad trials can speak with their coach for qualifying times.',
    'https://www.dikwing.com.hk/',
    10,
    true
  ),
  (
    'dikwing-contest-2',
    'contest_news',
    'Inter-School & Club Time Trials · 學界泳賽及泳會達標賽資訊',
    'Seasonal inter-school preparation schedule and Dik Wing Association internal time-trial updates.',
    'Stay informed on primary and secondary inter-school swimming competitions and Dik Wing time trials. Results and medal highlights are published regularly on the official Dik Wing website.',
    'https://www.dikwing.com.hk/',
    20,
    true
  ),
  (
    'dikwing-pools-hk',
    'pools_districts',
    'Hong Kong Island Pools · 港島區泳池地點',
    'Victoria Park, Morrison Hill, Kennedy Town & Sun Yat Sen Memorial Park.',
    'Relocating or looking for a closer training pool? Dik Wing runs beginner and squad sessions across Hong Kong Island pools including Victoria Park, Morrison Hill, Kennedy Town, and Sun Yat Sen Memorial Park. Contact your coach or administrator to request a district transfer.',
    'https://www.dikwing.com.hk/',
    10,
    true
  ),
  (
    'dikwing-pools-kln',
    'pools_districts',
    'Kowloon Pools · 九龍區泳池地點',
    'Kowloon Park, Lai Chi Kok Park / Mei Foo, Sham Shui Po, Morse Park, Kwun Tong & Kowloon Tsai.',
    'Multiple indoor heated and outdoor venues across Kowloon allow flexible weekday and weekend lessons. Families relocating within Kowloon can view available venues and switch pools smoothly.',
    'https://www.dikwing.com.hk/',
    20,
    true
  ),
  (
    'dikwing-pools-nt',
    'pools_districts',
    'New Territories Pools · 新界區泳池地點',
    'Hin Tin / Sha Tin / Ma On Shan, Shing Mun Valley / Tsuen Wan, Tsing Yi, Tuen Mun Northwest, Tung Chung & Tai Po.',
    'Wide district coverage across the New Territories for beginner kids classes and competitive development squads. Check the official site for the latest seasonal pool maintenance schedules and district timetables.',
    'https://www.dikwing.com.hk/',
    30,
    true
  ),
  (
    'dikwing-coaches-1',
    'coach_team',
    'Head Coach Cheung Dik Wing & Senior Coaching Team · 總教練張狄勇及專業教練團隊',
    'Led by award-winning Hong Kong Head Coach Cheung Dik Wing and experienced district head coaches.',
    'Dik Wing Association is led by renowned Hong Kong coach Cheung Dik Wing (former head coach of top Hong Kong Olympians) together with certified senior and district coaches dedicated to safe water confidence, technique mastery, and competitive progression.',
    'https://www.dikwing.com.hk/',
    10,
    true
  ),
  (
    'dikwing-coaches-2',
    'coach_team',
    'Kids Beginner & Youth Development Coaches · 兒童初階及青少年培訓教練',
    'Patient, encouraging instructors specialising in water confidence, treading water (踏水), and beginner strokes.',
    'Our youth and beginner coaching team builds step-by-step water confidence in a warm, structured environment—guiding young swimmers from their very first kick to confident freestyle, backstroke, breaststroke, and butterfly.',
    'https://www.dikwing.com.hk/',
    20,
    true
  ),
  (
    'dikwing-forum-1',
    'forum_articles',
    'Coach Cheung Training Forum · 張教練訓練討論區',
    'Scientific swimming methods, stroke technique Q&A, and training discussions from the Dik Wing community.',
    'Explore Coach Cheung’s training forum on dikwing.com.hk to read practical articles on stroke mechanics, breathing rhythm, warm-up routines, and parent-swimmer Q&A.',
    'https://www.dikwing.com.hk/',
    10,
    true
  ),
  (
    'dikwing-forum-2',
    'forum_articles',
    'Club Publications, Pool Safety & Parent Guide · 泳會公告、安全守則及家長須知',
    'Official club notices, adverse-weather arrangements, and what to bring to every swimming lesson.',
    'Review Dik Wing Association’s official publications, typhoon/rainstorm lesson policies, swimming gear checklist, and enrollment terms directly on the club website.',
    'https://www.dikwing.com.hk/',
    20,
    true
  )
ON CONFLICT (id) DO NOTHING;
