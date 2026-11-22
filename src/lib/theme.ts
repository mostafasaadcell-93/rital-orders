// Rital brand, same palette as rital-furniture.vercel.app
export const C = {
  bg: '#FFFFFF',
  ink: '#231D1D',
  muted: '#6F6866',
  line: '#ECE5E3',
  stone: '#F6F2F1',
  wine: '#8C1C21',
  wineDeep: '#6A1418',
  wineSoft: '#F8EDED',
  grey: '#7B7777',
  sand: '#E2C29F',
  sandSoft: '#F4E7DA',
  white: '#FFFFFF',
  danger: '#B3261E',
};

export const STATUS = {
  pending: { label: 'Pending', fg: '#8A5A00', bg: '#FDF1D8', hint: 'Waiting for the factory' },
  in_stock: { label: 'In Stock', fg: '#1D4E89', bg: '#E3EEFB', hint: 'Received in the stock' },
  delivered: { label: 'Delivered', fg: '#1E7A43', bg: '#E2F4E9', hint: 'On the truck to the client' },
} as const;

export const R = { sm: 8, md: 12, lg: 18 };
