-- Restore the profile snapshot without overwriting any profile already stored in D1.
INSERT OR IGNORE INTO profile (id, data) VALUES (1, '{"nickname":"芊茗静语","cn_name":"卢清茗","jp_name":"せんめいせいご","gender":"女","birth":"2009-10-30","mbti":"INFP","location":"广西 南宁市 青秀区","motto":"我们活着，就是对恶意最大的反抗！","exp":"","hrt":"","bilibili":"https://m.bilibili.com/space/3546391638968827","twitter":"@qmjy02","google":"19027582730a@gmail.com","other":"无","gender_custom":""}');

CREATE TABLE IF NOT EXISTS site_assets (
  asset_key TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  data BLOB NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
