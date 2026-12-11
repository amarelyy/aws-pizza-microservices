-- Runs once when the local PostgreSQL container starts with an empty volume.
-- orders_db is created by POSTGRES_DB, so only the other two are needed.
CREATE DATABASE menu_db;
CREATE DATABASE notification_db;
