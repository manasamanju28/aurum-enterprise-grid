import { PageHeader } from '../components';
import { ImportStudio } from '../import-studio';

export default function ImportPage() {
  return (
    <div className="stack">
      <PageHeader title="Import & edit">
        Upload an Excel or CSV file, edit it like a spreadsheet — cells, whole rows, add and delete — then save it to your system or download it.
      </PageHeader>
      <ImportStudio />
    </div>
  );
}
