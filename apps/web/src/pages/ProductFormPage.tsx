import { useNavigate } from 'react-router-dom';
import { ProductForm } from '@/components/ProductForm';
import { PageHeader } from '@/components/shared';

export function ProductFormPage() {
  const navigate = useNavigate();
  return (
    <>
      <PageHeader title="Novo produto" />
      <ProductForm onCancel={() => navigate('/produtos')} />
    </>
  );
}
