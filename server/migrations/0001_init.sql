set names utf8mb4;

create table `core_action_log` (`id` varchar(80) not null, `page_id` varchar(120) not null, `name` varchar(120) not null, `response` json null, `created_at` datetime(3) not null, primary key (`id`)) default character set utf8mb4 engine = InnoDB;
alter table `core_action_log` add index `core_action_log_created_at_index` (`created_at`);

create table `core_chat_messages` (`id` varchar(36) not null, `page_id` varchar(120) not null, `role` varchar(20) not null, `content` text not null, `meta` json null, `created_at` datetime(3) not null, primary key (`id`)) default character set utf8mb4 engine = InnoDB;
alter table `core_chat_messages` add index `core_chat_messages_page_id_created_at_index` (`page_id`, `created_at`);

create table `core_pages` (`id` varchar(120) not null, `plugin_id` varchar(60) not null, `current_version_id` varchar(36) not null, `plugin_version_id` varchar(36) not null, `plugin_hash` varchar(64) not null, primary key (`id`)) default character set utf8mb4 engine = InnoDB;
alter table `core_pages` add index `core_pages_plugin_id_index` (`plugin_id`);

create table `core_page_versions` (`id` varchar(36) not null, `page_id` varchar(120) not null, `version` int not null, `parent_id` varchar(36) null, `source` varchar(20) not null, `note` varchar(500) not null, `document` json not null, `created_at` datetime(3) not null, primary key (`id`)) default character set utf8mb4 engine = InnoDB;
alter table `core_page_versions` add unique `core_page_versions_page_id_version_unique` (`page_id`, `version`);

create table `core_plugins` (`id` varchar(60) not null, `enabled` tinyint(1) not null default true, `installed_at` datetime(3) not null, primary key (`id`)) default character set utf8mb4 engine = InnoDB;
