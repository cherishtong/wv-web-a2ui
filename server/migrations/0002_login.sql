set names utf8mb4;

create table `core_login_sessions` (`token_hash` varchar(64) not null, `master` varchar(64) not null, `expires_at` datetime(3) not null, `created_at` datetime(3) not null, primary key (`token_hash`)) default character set utf8mb4 engine = InnoDB;

create table `core_users` (`id` varchar(36) not null, `password` varchar(200) not null, `salt` varchar(64) not null, `iterations` int not null, `created_at` datetime(3) not null, primary key (`id`)) default character set utf8mb4 engine = InnoDB;
