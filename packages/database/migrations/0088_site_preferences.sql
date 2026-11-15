ALTER TABLE instance_state ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE instance_state ADD COLUMN help_url TEXT NOT NULL DEFAULT '';
ALTER TABLE instance_state ADD COLUMN default_language TEXT NOT NULL DEFAULT 'zh-CN';
ALTER TABLE instance_state ADD COLUMN timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai';
