import { pfasListsForCode } from '../../../engine/constants/pfasUseLists';
import { usePfasUseLists } from '../../hooks/useDiscoveryQueries';
import { pfasUseSummary } from './facilityIndustry';

interface PfasUseLineProps {
  code: string;
}

// Under an industry in the facility popup: which suspected PFAS-use lists name
// it. Nothing for a code on no list, to keep the popup short.
export function PfasUseLine({ code }: PfasUseLineProps) {
  const { data: membership } = usePfasUseLists();
  if (!membership) return null;
  const lists = pfasListsForCode(code, membership);
  if (!lists.length) return null;
  return (
    <div className="popup-pfas-use" title={lists.map((list) => list.label).join('\n')}>
      {pfasUseSummary(lists.length, membership.lists.length)} ({lists.map((list) => list.short).join(', ')})
    </div>
  );
}
