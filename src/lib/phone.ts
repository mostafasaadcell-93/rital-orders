// Lebanese numbers for WhatsApp: "03 123456" -> 9613123456 (WhatsApp needs the country code)
export function waNumber(phone: string): string {
  let d = phone.replace(/[^\d]/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('961')) return d;
  else if (d.startsWith('0')) d = '961' + d.slice(1);
  else if (d.length <= 8) d = '961' + d;
  return d;
}
