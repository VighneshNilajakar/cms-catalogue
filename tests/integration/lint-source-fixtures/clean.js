export async function f(url, el) {
  const data = await fetch(url).then((r) => r.json());
  const all = await Promise.allSettled([Promise.resolve(1)]);
  const names = ["a", "b"].flatMap((s) => [s]);
  const maybe = data?.items ?? [];
  const node = document.createElement("span");
  node.textContent = String(maybe.length) + names.length + all.length;
  el.appendChild(node);
  return maybe;
}
