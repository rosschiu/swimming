ALTER TABLE school_resources DROP CONSTRAINT IF EXISTS school_resources_category_check;
ALTER TABLE school_resources ADD CONSTRAINT school_resources_category_check
  CHECK (category IN ('contest_news', 'pools_districts', 'coach_team', 'forum_articles', 'lcsd_hours'));

INSERT INTO school_resources (id, category, title, summary, body, url, sort_order, active) VALUES
  (
    'lcsd-shing-mun-valley',
    'lcsd_hours',
    'LCSD Shing Mun Valley Swimming Pool · 康文署城門谷游泳池官方開放時間',
    'Official LCSD session hours, Monday weekly cleansing schedule, and annual maintenance notice (swpId=25).',
    'Address: 21 Shing Mun Road, Tsuen Wan, N.T. (Tel: 2416 0522 / 2414 8985). Please verify real-time temporary closures and annual maintenance dates on the official LCSD page before departing.',
    'https://www.lcsd.gov.hk/clpss/tc/webApp/Swimming.do?swpId=25',
    10,
    true
  )
ON CONFLICT (id) DO NOTHING;
