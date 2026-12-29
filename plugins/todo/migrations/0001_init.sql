set names utf8mb4;

create table `todo_items` (`id` varchar(64) not null, `title` varchar(200) not null, `done` tinyint(1) not null default false, `position` int not null, `created_at` datetime(3) not null, `updated_at` datetime(3) not null, primary key (`id`)) default character set utf8mb4 engine = InnoDB;
