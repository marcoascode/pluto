-- 048 · v0.18.51 · Agência Autônoma: páginas de vagas do site para o "algo a mais" das LPs
/* Lista de {label, url, keywords, general}: o Estrategista escolhe a página da área que combina com o tema da LP; a marcada
   como geral (no máximo uma) serve quando nenhuma área combina. Vazia = como antes (categorias do WordPress ou a home). */
ALTER TABLE arb_sites ADD COLUMN extra_pages JSONB NOT NULL DEFAULT '[]'::jsonb;

/* As seis páginas de vagas já publicadas em en.novosbeneficios.com (só se o site estiver na Agência e sem lista). */
UPDATE arb_sites s SET extra_pages = '[
  {"label": "Healthcare & Caregiver", "url": "https://en.novosbeneficios.com/vip-healthcare-jobs/", "keywords": "caregiver, home health aide, CNA, medical assistant, nursing, healthcare, medical administrative", "general": false},
  {"label": "Cleaning & Hospitality", "url": "https://en.novosbeneficios.com/vip-cleaning-jobs/", "keywords": "cleaning, janitor, housekeeping, dishwasher, hotel, hospitality", "general": false},
  {"label": "Warehouse & Logistics", "url": "https://en.novosbeneficios.com/vip-warehouse-jobs/", "keywords": "warehouse, forklift, material handler, picker, packer, logistics, distribution center", "general": false},
  {"label": "Entry Level CDL", "url": "https://en.novosbeneficios.com/vip-entry-level-cdl-jobs/", "keywords": "CDL, truck driver, trucking, paid CDL training, delivery driver, transport", "general": false},
  {"label": "Remote & Data Entry", "url": "https://en.novosbeneficios.com/vip-remote-data-entry-jobs/", "keywords": "remote, work from home, data entry, virtual assistant, customer service remote", "general": false},
  {"label": "Immediate Hire & Entry Level", "url": "https://en.novosbeneficios.com/vip-immediate-hire-entry-level-jobs/", "keywords": "immediate hire, no experience, entry level, hiring now, same day hire", "general": false}
]'::jsonb
  FROM domains d
 WHERE d.id = s.domain_id AND lower(regexp_replace(d.hostname, '^www\.', '')) = 'en.novosbeneficios.com' AND s.extra_pages = '[]'::jsonb;
