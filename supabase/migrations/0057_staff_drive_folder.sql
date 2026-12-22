-- Odkaz na osobný priečinok makléra vo firemnom Google Disku NajBývania (fotky, videá, podklady, hotové výstupy).
-- Súbory sa neukladajú do Supabase, v Rozii je len odkaz. Právo na priečinok rieši zdieľanie na Disku.
-- Čítať ho smie maklér (vlastný riadok) a admin; zapisovať iba admin (existujúce RLS politiky tabuľky staff).
alter table staff add column if not exists drive_folder_url text
  constraint staff_drive_folder_url_check check (drive_folder_url is null or (length(drive_folder_url) <= 200 and drive_folder_url ~ '^https://drive\.google\.com/drive/folders/[A-Za-z0-9_-]+(\?usp=[a-z_]+)?$'));
