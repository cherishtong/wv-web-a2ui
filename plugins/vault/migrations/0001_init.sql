set names utf8mb4;

create table `vault_entries` (`id` varchar(64) not null, `title` varchar(200) not null, `category` varchar(300) not null, `url` varchar(500) not null, `enc` json not null, `created_at` datetime(3) not null, `updated_at` datetime(3) not null, primary key (`id`)) default character set utf8mb4 engine = InnoDB;

create table `vault_setting` (`id` varchar(20) not null, `login_hash` varchar(100) not null, `login_salt` varchar(100) not null, `iterations` int not null, `wrapped_dk` json not null, `created_at` datetime(3) not null, primary key (`id`)) default character set utf8mb4 engine = InnoDB;
