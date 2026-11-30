-- 450_listing_stock_photos_null.sql
-- Listing stock photos (ledger `2026-11-30-listing-stock-photo-sweep`): the three listing seeds no longer carry an
-- Unsplash URL, and this clears the same URLs from the rows they already wrote. DATA ONLY, IDEMPOTENT.
-- Each statement sets ONE column to NULL where it holds EXACTLY a listed stock URL; no INSERT, no other column, and a
-- row whose photo is a host upload (anything else) is never touched. 45 exact URLs across the three seeds: 45
-- `provider_services.service_image` statements (the three seeds all wrote that column) and the 9 vendor photos on
-- `service_provider_forms.photo1` (the Kyoto vendor forms; the other 36 URLs were never written to a form row).
-- Expected rowcount per statement: the rows still holding that exact URL, 0 after the first run.

UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1455619452474-d2be8b1e70cd?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1480796927426-f609979314bd?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1483347756197-71ef80e95f73?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1487530811015-780780a4b0f7?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1488190211105-8b0e65b80b4e?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1489749798305-4fea3ae63d43?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1490806843957-31f4c9a91c65?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1496442226666-8d4d0e62e6e9?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1497366216548-37526070297c?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1499856871958-5b9627545d1a?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1504754524776-8f4f37790ca0?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1504893524553-b855bce32c67?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1508009603885-50cf7c579365?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1512813305858-8e0936a4e3f2?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1518638150340-f706e86654de?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1519225421980-715cb0215aed?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1520250497591-112f2f40a3f4?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1521791136064-7986c2920216?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1523906834658-6e24ef2386f9?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1526392060635-9d6019884377?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1528360983277-13d401cdc186?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1531968455001-5c5272a41129?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1533105079780-92b9be482077?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1540959733332-eab4deabeeaf?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1541701494587-cb58502866ab?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1542314831-068cd1dbfeeb?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1552465011-b4e21bf6e79a?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1552733407-5d5c46c3bb3b?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1552832230-c0197dd311b5?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1555400038-63f5ba517a47?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1555881490-b7728d2e8e39?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1555993539-1732b0258235?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1566073771259-6a8506099945?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1570077188670-e3a8d69ac5ff?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1584208039627-c612ecfd02e7?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1605559424843-9e4c228bf1c2?w=800';
UPDATE provider_services SET service_image = NULL WHERE service_image = 'https://images.unsplash.com/photo-1621283788661-2b81f42e4a2a?w=800';

-- The Kyoto vendor forms (service_provider_forms.photo1) — the 9 stock photos in that seed's IMG map.

UPDATE service_provider_forms SET photo1 = NULL WHERE photo1 = 'https://images.unsplash.com/photo-1487530811015-780780a4b0f7?w=800';
UPDATE service_provider_forms SET photo1 = NULL WHERE photo1 = 'https://images.unsplash.com/photo-1497366216548-37526070297c?w=800';
UPDATE service_provider_forms SET photo1 = NULL WHERE photo1 = 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=800';
UPDATE service_provider_forms SET photo1 = NULL WHERE photo1 = 'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?w=800';
UPDATE service_provider_forms SET photo1 = NULL WHERE photo1 = 'https://images.unsplash.com/photo-1519225421980-715cb0215aed?w=800';
UPDATE service_provider_forms SET photo1 = NULL WHERE photo1 = 'https://images.unsplash.com/photo-1521791136064-7986c2920216?w=800';
UPDATE service_provider_forms SET photo1 = NULL WHERE photo1 = 'https://images.unsplash.com/photo-1528360983277-13d401cdc186?w=800';
UPDATE service_provider_forms SET photo1 = NULL WHERE photo1 = 'https://images.unsplash.com/photo-1541701494587-cb58502866ab?w=800';
UPDATE service_provider_forms SET photo1 = NULL WHERE photo1 = 'https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?w=800';
