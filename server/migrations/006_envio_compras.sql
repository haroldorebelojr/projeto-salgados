-- Envio da lista de compras por WhatsApp (via n8n): número do fornecedor e registro do envio.
alter table fornecedor add column whatsapp text not null default '';
alter table compra add column enviada_em timestamptz;
alter table compra add column enviada_para text not null default '';
