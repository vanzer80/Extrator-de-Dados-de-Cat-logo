

export interface ImageInfo {
  filename: string;
  page: number;
  hash: string;
  base64: string; // Storing the base64 string of the rendered page
}

export interface ProductData {
  produto_nome: string | null;
  modelo: string | null;
  codigo: string | null;
  categoria: string | null;
  descricao: string | null;
  especificacoes: { key: string; value: string }[];
  imagens: ImageInfo[];
  origem: {
    source_pdf: string;
    page: number;
  };
  avisos: string[];
}

export interface PageTask {
  file: File;
  pageNumber: number;
}
