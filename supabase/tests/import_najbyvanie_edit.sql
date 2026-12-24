-- Po dvojnásobnom importe: maklér upraví klienta v Rozii. Tretí beh importu to nesmie prepísať (kontrola v import_najbyvanie_check.sql).
update clients set full_name = 'Upravené v Rozii', phone = '+421900000000' where source = 'najbyvanie-import' and source_id = '101';
