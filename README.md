# AB Steak Order

Web order bahan baku kitchen untuk AB Steak. Stack: Next.js, Supabase Auth + PostgreSQL, dan WhatsApp click-to-chat. Aplikasi menggunakan database Supabase bersama agar pesanan, bahan baku, dan supplier terlihat sama bagi semua akun.

## Setup lokal

1. Buat project di [Supabase](https://supabase.com) dan salin **Project URL** serta **publishable key** (atau legacy anon key) dari Project Settings → API.
2. Salin `.env.example` sebagai `.env.local`, lalu isi nilai yang benar. Project URL biasanya berbentuk `https://<project-ref>.supabase.co`. Jangan pernah memasukkan service-role/secret key di frontend atau meng-commit `.env.local`.
3. Buka Supabase Dashboard → SQL Editor, jalankan seluruh `supabase/schema.sql`.
4. Di Supabase Authentication → Providers, aktifkan Email. Untuk produksi, matikan public signups dan buat akun melalui Dashboard → Authentication → Users → Add user.
5. Pengguna baru otomatis mendapat role `staff`. Setelah membuat akun admin pertama, jalankan SQL berikut di SQL Editor dan ganti email/nama:

   ```sql
   update public.profiles
   set role = 'admin', full_name = 'Nama Admin'
   where id = (select id from auth.users where email = 'admin@contoh.com');
   ```

   Peningkatan role hanya dilakukan dari SQL Editor tepercaya. Jangan beri hak mengubah role kepada user dari browser.
6. Instal dan jalankan aplikasi:

   ```bash
   npm install
   npm run dev
   ```

   Buka http://localhost:3000.

## Hak akses

- **Admin**: tambah dan edit bahan baku, tambah supplier, melihat pesanan bersama, dan memperbarui status pesanan.
- **Staff**: melihat master data bersama dan membuat pesanan. Staff tidak dapat mengubah bahan, supplier, atau status pesanan.
- Semua akses database dibatasi dengan PostgreSQL Row Level Security. Jalankan schema sebelum memakai aplikasi.

## WhatsApp

`NEXT_PUBLIC_WHATSAPP_NUMBER` adalah nomor WhatsApp tujuan dalam format internasional tanpa `+` atau spasi, misalnya `6281234567890`. Untuk saat ini contoh file environment telah berisi nomor yang diberikan: `6285157399310`. Setelah order tersimpan, tombol WhatsApp membuka chat berisi detail pesanan. Ini memakai click-to-chat, bukan WhatsApp Business API atau pengiriman otomatis.

## Catatan deploy

Deploy ke Vercel atau layanan Node.js, tambahkan tiga environment variable dari `.env.example` di pengaturan project hosting, lalu redeploy. Jangan taruh secret key dalam variable `NEXT_PUBLIC_*`. Supabase harus tetap mengaktifkan RLS.
