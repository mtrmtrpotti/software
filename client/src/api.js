const API = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
export function getToken(){ return localStorage.getItem("scanit_token"); }
export function setToken(token){ localStorage.setItem("scanit_token", token); }
export function clearToken(){ localStorage.removeItem("scanit_token"); }
export async function request(path, options = {}) {
  const token = getToken();
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(options.headers || {}) }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || "Something went wrong");
  return body;
}