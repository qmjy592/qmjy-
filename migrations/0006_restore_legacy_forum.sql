ALTER TABLE forum_posts ADD COLUMN legacy_time TEXT;

-- One-time recovery of the nine posts present in the main-branch forum.json snapshot.
-- Insert in reverse file order because /forum/get returns newest IDs first.
INSERT INTO forum_posts (content, legacy_time) VALUES
('小猫正在访问你的网站!', '刚刚'),
('nya~（留爪印）' || char(10), '刚刚'),
('nya~（留爪印）' || char(10), '刚刚'),
('nya~（留爪印）' || char(10), '刚刚'),
('你好', '刚刚'),
('你好我是仙女', '刚刚'),
('猫猫探头🐱🐱', '09月26日 20:32'),
('喵喵', '09月26日 20:53'),
('创作者到此一游', '09月26日 21:24');
