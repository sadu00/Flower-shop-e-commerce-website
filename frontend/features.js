const FAPI = "https://flower-shop-e-commerce-website-nu.vercel.app/api";
const fcall = async (path, method = 'GET') => {
  const r = await fetch(FAPI + path, { method, headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
  const d = await r.json();
  if (!r.ok) throw new Error(d.message);
  return d;
};
async function payOnline(id) {
  try { location.href = (await fcall(`/orders/${id}/payment-session`, 'POST')).url; }
  catch (e) { alert(e.message); }
}
// Wishlist button under every product rating
new MutationObserver(() => document.querySelectorAll('[id^="rating-"]:not([data-w])').forEach(el => {
  el.dataset.w = 1;
  const b = document.createElement('button');
  b.className = 'btn btn-sm btn-outline-danger mb-2'; b.textContent = '♡ Wishlist';
  b.onclick = () => fcall('/wishlist/' + el.id.slice(7), 'POST').then(() => b.textContent = '♥ Saved').catch(e => alert(e.message));
  el.after(b);
})).observe(document.body, { childList: true, subtree: true });
if (document.querySelector('[id^="rating-"], #checkoutForm')) {
  const w = document.createElement('button');
  w.className = 'btn btn-danger position-fixed bottom-0 start-0 m-3'; w.textContent = '♥ My Wishlist';
  w.onclick = () => fcall('/wishlist').then(d => alert(d.products.map(p => `${p.title} - ৳${p.price}`).join('\n') || 'Wishlist is empty')).catch(e => alert(e.message));
  document.body.append(w);
}
