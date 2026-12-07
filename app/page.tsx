"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

type Ingredient = { id: string; name: string; unit: string; min_stock: number; active: boolean; supplier_id: string | null; suppliers?: { name: string } | null };
type Supplier = { id: string; name: string; phone: string | null };
type DraftItem = { ingredient_id: string; quantity: number };
type Order = { id: string; status: string; created_at: string; notes: string | null; order_items: { id: string; ingredient_name: string; supplier_name: string; quantity: number; unit: string }[] };
type Profile = { full_name: string | null; role: "admin" | "staff" };

const whatsappNumber = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || "").replace(/\D/g, "");

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [draft, setDraft] = useState<DraftItem[]>([]);
  const [notes, setNotes] = useState("");
  const [latestWhatsApp, setLatestWhatsApp] = useState("");
  const [ingredientName, setIngredientName] = useState("");
  const [ingredientUnit, setIngredientUnit] = useState("kg");
  const [ingredientMin, setIngredientMin] = useState("1");
  const [ingredientSupplier, setIngredientSupplier] = useState("");
  const [editingId, setEditingId] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [supplierPhone, setSupplierPhone] = useState("");

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, current) => setSession(current));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session || !supabase) { setProfile(null); setLoading(false); return; }
    let mounted = true;
    async function loadData() {
      setLoading(true);
      const [p, i, s, o] = await Promise.all([
        supabase!.from("profiles").select("full_name, role").eq("id", session!.user.id).single(),
        supabase!.from("ingredients").select("id,name,unit,min_stock,active,supplier_id,suppliers(name)").order("name"),
        supabase!.from("suppliers").select("id,name,phone").order("name"),
        supabase!.from("orders").select("id,status,created_at,notes,order_items(id,ingredient_name,supplier_name,quantity,unit)").order("created_at", { ascending: false }).limit(30),
      ]);
      if (!mounted) return;
      if (p.error) setMessage("Akun belum memiliki profil. Periksa setup SQL atau minta admin menyiapkan akses.");
      else setProfile(p.data as Profile);
      if (i.error || s.error || o.error) setMessage("Data belum dapat dimuat. Pastikan SQL schema sudah dijalankan di Supabase.");
      setIngredients((i.data || []) as Ingredient[]);
      setSuppliers((s.data || []) as Supplier[]);
      setOrders((o.data || []) as Order[]);
      setLoading(false);
    }
    loadData();
    return () => { mounted = false; };
  }, [session]);

  const isAdmin = profile?.role === "admin";
  const activeIngredients = useMemo(() => ingredients.filter((item) => item.active), [ingredients]);
  const draftTotal = draft.reduce((sum, item) => sum + Number(item.quantity || 0), 0);

  async function signIn(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true); setMessage("");
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    setMessage(error ? error.message : "Berhasil masuk.");
  }

  async function signOut() {
    await supabase?.auth.signOut();
    setProfile(null); setMessage("");
  }

  async function refreshData() {
    if (!supabase) return;
    const [i, s, o] = await Promise.all([
      supabase.from("ingredients").select("id,name,unit,min_stock,active,supplier_id,suppliers(name)").order("name"),
      supabase.from("suppliers").select("id,name,phone").order("name"),
      supabase.from("orders").select("id,status,created_at,notes,order_items(id,ingredient_name,supplier_name,quantity,unit)").order("created_at", { ascending: false }).limit(30),
    ]);
    setIngredients((i.data || []) as Ingredient[]); setSuppliers((s.data || []) as Supplier[]); setOrders((o.data || []) as Order[]);
  }

  function addDraftItem() {
    const id = activeIngredients[0]?.id;
    if (!id) { setMessage("Tambahkan bahan baku terlebih dahulu."); return; }
    setDraft((current) => [...current, { ingredient_id: id, quantity: 1 }]);
  }

  async function submitOrder(event: FormEvent) {
    event.preventDefault();
    if (!supabase || draft.length === 0) return;
    setBusy(true); setMessage("");
    const { data, error } = await supabase.rpc("create_order", { p_items: draft, p_notes: notes || null });
    if (error) { setMessage(`Pesanan gagal disimpan: ${error.message}`); setBusy(false); return; }
    const details = draft.map((line) => {
      const item = ingredients.find((x) => x.id === line.ingredient_id);
      return `• ${item?.name || "Bahan"} — ${line.quantity} ${item?.unit || ""} (Supplier: ${item?.suppliers?.name || "Belum ditentukan"})`;
    }).join("\n");
    const text = `Pesanan bahan baku AB Steak\nNo. pesanan: ${String(data).slice(0, 8)}\n${details}${notes ? `\nCatatan: ${notes}` : ""}`;
    setLatestWhatsApp(whatsappNumber ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(text)}` : "");
    setDraft([]); setNotes(""); setBusy(false); setMessage("Pesanan berhasil disimpan."); await refreshData();
  }

  async function saveIngredient(event: FormEvent) {
    event.preventDefault(); if (!supabase) return;
    setBusy(true);
    const values = { name: ingredientName.trim(), unit: ingredientUnit.trim(), min_stock: Number(ingredientMin) || 0, supplier_id: ingredientSupplier || null, active: true };
    const query = editingId ? supabase.from("ingredients").update(values).eq("id", editingId) : supabase.from("ingredients").insert(values);
    const { error } = await query;
    setBusy(false);
    if (error) { setMessage(`Tidak dapat menyimpan bahan: ${error.message}`); return; }
    resetIngredientForm(); setMessage("Data bahan baku tersimpan."); await refreshData();
  }

  function resetIngredientForm() { setEditingId(""); setIngredientName(""); setIngredientUnit("kg"); setIngredientMin("1"); setIngredientSupplier(""); }
  function startEdit(item: Ingredient) { setEditingId(item.id); setIngredientName(item.name); setIngredientUnit(item.unit); setIngredientMin(String(item.min_stock)); setIngredientSupplier(item.supplier_id || ""); window.scrollTo({ top: 0, behavior: "smooth" }); }

  async function saveSupplier(event: FormEvent) {
    event.preventDefault(); if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.from("suppliers").insert({ name: supplierName.trim(), phone: supplierPhone.trim() || null });
    setBusy(false);
    if (error) { setMessage(`Tidak dapat menyimpan supplier: ${error.message}`); return; }
    setSupplierName(""); setSupplierPhone(""); setMessage("Supplier berhasil ditambahkan."); await refreshData();
  }

  async function updateStatus(order: Order) {
    if (!supabase || !isAdmin) return;
    const next = order.status === "pending" ? "ordered" : order.status === "ordered" ? "received" : "pending";
    const { error } = await supabase.from("orders").update({ status: next }).eq("id", order.id);
    if (error) setMessage(error.message); else await refreshData();
  }

  if (!supabase) return <main className="setup-screen"><section className="setup-card"><div className="brand-mark">AB</div><p className="eyebrow">KITCHEN PROCUREMENT</p><h1>AB Steak Order</h1><p className="muted">Aplikasi belum terhubung ke database online. Tambahkan konfigurasi Supabase agar semua pengguna dapat berbagi data.</p><div className="setup-steps"><b>Langkah berikutnya</b><ol><li>Salin <code>.env.example</code> menjadi <code>.env.local</code>.</li><li>Isi Project URL dan publishable/anon key dari Supabase.</li><li>Jalankan <code>supabase/schema.sql</code> di SQL Editor Supabase.</li><li>Mulai aplikasi dengan <code>npm install</code> lalu <code>npm run dev</code>.</li></ol></div><p className="small muted">Jangan gunakan service-role key di frontend atau commit kredensial ke repository.</p></section></main>;

  if (!session) return <main className="login-screen"><div className="login-aside"><div className="brand-mark light">AB</div><p className="eyebrow">AB STEAK · KITCHEN</p><h1>Pesanan bahan baku, lebih rapi.</h1><p>Kelola supplier dan kebutuhan dapur dalam satu tempat.</p><div className="aside-foot">Procurement workspace · Jakarta</div></div><section className="login-panel"><div className="login-box"><p className="eyebrow">SELAMAT DATANG</p><h2>Masuk ke workspace</h2><p className="muted">Gunakan akun yang telah dibuat oleh admin.</p><form onSubmit={signIn} className="stack"><label>Email<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nama@absteak.com" /></label><label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Masukkan password" /></label><button className="button primary full" disabled={busy}>{busy ? "Memproses…" : "Masuk"}</button></form>{message && <p className="notice">{message}</p>}<p className="small muted bottom-note">Akun admin/staff dibuat melalui Supabase Auth. Pendaftaran terbuka tidak diaktifkan.</p></div></section></main>;

  if (loading) return <main className="loading">Memuat workspace…</main>;
  if (!profile) return <main className="loading"><div className="setup-card"><h2>Akses belum disiapkan</h2><p>{message || "Profil akun belum tersedia."}</p><p className="small">Minta admin memastikan akun terdaftar dan profil role tersedia di Supabase.</p><button className="button secondary" onClick={signOut}>Keluar</button></div></main>;

  return <main className="app-shell"><aside className="sidebar"><div className="brand-row"><div className="brand-mark">AB</div><div><b>AB STEAK</b><span>ORDER DESK</span></div></div><div className="side-label">WORKSPACE</div><a className="nav-item active" href="#overview">▦ <span>Ringkasan</span></a><a className="nav-item" href="#order">＋ <span>Buat pesanan</span></a><a className="nav-item" href="#inventory">▤ <span>Bahan baku</span></a><div className="sidebar-bottom"><div className="user-card"><div className="avatar">{(profile.full_name || session.user.email || "A").slice(0, 1).toUpperCase()}</div><div className="user-meta"><b>{profile.full_name || session.user.email}</b><span>{isAdmin ? "Administrator" : "Staff kitchen"}</span></div><button title="Keluar" className="icon-button" onClick={signOut}>↗</button></div></div></aside>
    <section className="main-area"><header className="topbar"><div><span className="crumb">AB STEAK / </span><b>Order Desk</b></div><div className="top-actions"><span className="live-dot">Database online</span><span className="date-text">{new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" }).format(new Date())}</span></div></header>
      <div className="content" id="overview"><div className="welcome-row"><div><p className="eyebrow">PROCUREMENT OVERVIEW</p><h1>Selamat bekerja, {profile.full_name?.split(" ")[0] || "Tim"}.</h1><p className="muted">Kelola kebutuhan bahan baku kitchen AB Steak.</p></div><a className="button primary" href="#order">＋ Buat pesanan</a></div>
      {message && <div className="notice inline-notice">{message}<button onClick={() => setMessage("")}>×</button></div>}
      <div className="stats-grid"><article className="stat-card"><span className="stat-icon gold">▤</span><span className="stat-label">Bahan aktif</span><strong>{activeIngredients.length}</strong><small>jenis bahan baku</small></article><article className="stat-card"><span className="stat-icon green">▧</span><span className="stat-label">Supplier</span><strong>{suppliers.length}</strong><small>terdaftar</small></article><article className="stat-card"><span className="stat-icon blue">◷</span><span className="stat-label">Pesanan terbuka</span><strong>{orders.filter((o) => o.status === "pending" || o.status === "ordered").length}</strong><small>menunggu / diproses</small></article></div>
      <div className="workspace-grid"><section className="panel order-panel" id="order"><div className="panel-heading"><div><p className="eyebrow">ORDER FORM</p><h2>Buat pesanan baru</h2></div><span className="tag">STAFF & ADMIN</span></div><form onSubmit={submitOrder}><div className="order-lines">{draft.length === 0 && <div className="empty-lines">Belum ada item. Tambahkan bahan yang ingin dipesan.</div>}{draft.map((line, index) => <div className="order-line" key={`${index}-${line.ingredient_id}`}><label className="line-product"><span>Bahan baku</span><select required value={line.ingredient_id} onChange={(e) => setDraft((current) => current.map((x, i) => i === index ? { ...x, ingredient_id: e.target.value } : x))}>{activeIngredients.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.suppliers?.name || "Tanpa supplier"}</option>)}</select></label><label className="line-qty"><span>Jumlah</span><div className="qty-wrap"><input required min="0.01" step="0.01" type="number" value={line.quantity} onChange={(e) => setDraft((current) => current.map((x, i) => i === index ? { ...x, quantity: Number(e.target.value) } : x))} /><small>{ingredients.find((x) => x.id === line.ingredient_id)?.unit}</small></div></label><button type="button" className="remove-button" title="Hapus item" onClick={() => setDraft((items) => items.filter((_, i) => i !== index))}>×</button></div>)}</div><button type="button" className="add-line" onClick={addDraftItem}>＋ Tambah item bahan</button><label className="notes-label">Catatan pesanan <span>(opsional)</span><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Contoh: kirim sebelum jam 10 pagi" /></label><div className="submit-row"><span className="small muted">{draft.length} item · {draftTotal} total kuantitas</span><button className="button primary" disabled={busy || draft.length === 0}>{busy ? "Menyimpan…" : "Kirim pesanan →"}</button></div></form>{latestWhatsApp && <a className="whatsapp-link" target="_blank" rel="noreferrer" href={latestWhatsApp}>☏ Buka WhatsApp untuk mengirim detail pesanan</a>}{!whatsappNumber && <p className="small muted">WhatsApp belum dikonfigurasi. Isi NEXT_PUBLIC_WHATSAPP_NUMBER untuk mengaktifkan tombol.</p>}</section>
      <section className="panel inventory-panel" id="inventory"><div className="panel-heading"><div><p className="eyebrow">MASTER DATA</p><h2>Bahan baku</h2></div><span className="count-pill">{activeIngredients.length} aktif</span></div><div className="ingredient-list">{ingredients.length === 0 && <p className="empty-lines">Belum ada bahan baku.</p>}{ingredients.slice(0, 8).map((item) => <div className="ingredient-row" key={item.id}><span className="ingredient-avatar">{item.name.slice(0, 1).toUpperCase()}</span><div className="ingredient-meta"><b>{item.name}</b><span>{item.suppliers?.name || "Supplier belum dipilih"} · min. {item.min_stock} {item.unit}</span></div><span className={`status-chip ${item.active ? "active-chip" : "inactive-chip"}`}>{item.active ? item.unit : "nonaktif"}</span>{isAdmin && <button className="edit-button" onClick={() => startEdit(item)}>Edit</button>}</div>)}</div><a className="text-link" href="#admin-tools">Kelola master data →</a></section></div>
      <section className="panel history-panel"><div className="panel-heading"><div><p className="eyebrow">ACTIVITY</p><h2>Pesanan terbaru</h2></div><span className="small muted">30 pesanan terakhir</span></div><div className="table-wrap"><table><thead><tr><th>Pesanan</th><th>Waktu</th><th>Item</th><th>Status</th>{isAdmin && <th>Aksi</th>}</tr></thead><tbody>{orders.length === 0 && <tr><td colSpan={isAdmin ? 5 : 4} className="empty-table">Belum ada pesanan.</td></tr>}{orders.map((order) => <tr key={order.id}><td><b>#{order.id.slice(0, 8).toUpperCase()}</b>{order.notes && <small className="table-notes">{order.notes}</small>}</td><td>{new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(new Date(order.created_at))}</td><td>{order.order_items?.map((item) => `${item.ingredient_name} (${item.quantity} ${item.unit})`).join(", ") || "—"}</td><td><span className={`status-chip status-${order.status}`}>{order.status === "pending" ? "Menunggu" : order.status === "ordered" ? "Diproses" : order.status === "received" ? "Diterima" : "Dibatalkan"}</span></td>{isAdmin && <td><button className="edit-button" onClick={() => updateStatus(order)}>Ubah status</button></td>}</tr>)}</tbody></table></div></section>
      {isAdmin && <section className="admin-tools" id="admin-tools"><div className="admin-title"><p className="eyebrow">ADMIN CONSOLE</p><h2>Kelola data master</h2><p className="muted">Panel ini hanya tersedia untuk akun administrator.</p></div><div className="admin-grid"><form className="panel admin-form" onSubmit={saveIngredient}><div className="panel-heading"><h3>{editingId ? "Edit bahan baku" : "Tambah bahan baku"}</h3>{editingId && <button type="button" className="edit-button" onClick={resetIngredientForm}>Batal edit</button>}</div><label>Nama bahan<input required value={ingredientName} onChange={(e) => setIngredientName(e.target.value)} placeholder="Contoh: Tenderloin" /></label><div className="form-two"><label>Satuan<input required value={ingredientUnit} onChange={(e) => setIngredientUnit(e.target.value)} placeholder="kg, liter, pcs" /></label><label>Stok minimum<input type="number" min="0" step="0.01" value={ingredientMin} onChange={(e) => setIngredientMin(e.target.value)} /></label></div><label>Supplier<select value={ingredientSupplier} onChange={(e) => setIngredientSupplier(e.target.value)}><option value="">Belum ditentukan</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label><button className="button primary" disabled={busy}>{editingId ? "Simpan perubahan" : "＋ Tambah bahan"}</button></form><form className="panel admin-form" onSubmit={saveSupplier}><div className="panel-heading"><h3>Tambah supplier</h3></div><label>Nama supplier<input required value={supplierName} onChange={(e) => setSupplierName(e.target.value)} placeholder="Nama perusahaan" /></label><label>Nomor telepon <span className="muted">(opsional)</span><input value={supplierPhone} onChange={(e) => setSupplierPhone(e.target.value)} placeholder="+62…" /></label><button className="button secondary" disabled={busy}>＋ Tambah supplier</button><div className="supplier-mini"><b>Supplier terdaftar</b>{suppliers.length ? suppliers.map((s) => <span key={s.id}>{s.name}{s.phone ? ` · ${s.phone}` : ""}</span>) : <span className="muted">Belum ada supplier.</span>}</div></form></div></section>}
      <footer className="footer">AB Steak Order <span>·</span> Kitchen procurement workspace</footer></div></section></main>;
}
