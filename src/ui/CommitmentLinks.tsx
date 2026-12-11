import { ArrowUpRight, BookMarked, ChevronRight } from 'lucide-react';
import type { CommitmentItem, ResourceSummary } from '../operations/types.js';
import { resourceLabel } from './labels.js';
import { domainOf, linkHref } from './resources/links.js';

interface CommitmentLinksProps {
  links: CommitmentItem['resources'];
  resources: ResourceSummary[];
  compact?: boolean;
}

export function CommitmentLinks({ links, resources, compact }: CommitmentLinksProps) {
  if (!links.length) return null;
  const ordered = [...links].sort((a, b) => a.role.localeCompare(b.role));
  return (
    <ul className="commitment-links" aria-label="Linked resources">
      {ordered.map((link) => {
        const url = resources.find((resource) => resource.id === link.id)?.url;
        const label = resourceLabel({ title: link.title, url });
        const href = url && linkHref(url);
        const external = href && /^https?:\/\//i.test(href);
        const role = link.role === 'main' ? 'Main' : 'Supporting';
        const detail = `/resources?resource=${encodeURIComponent(link.id)}`;
        return (
          <li key={link.id}>
            {!compact && <span>{role}</span>}
            <a
              href={external ? href : detail}
              target={external ? '_blank' : undefined}
              rel="noreferrer"
              title={`${role} resource: ${label}`}
              aria-label={`${role} resource: ${label}${external ? ' (opens in new tab)' : ''}`}
            >
              <span>
                {compact && ordered.length === 1 && external && url ? domainOf(url) : label}
              </span>
              {external ? (
                <ArrowUpRight size={16} aria-hidden="true" />
              ) : (
                <ChevronRight size={16} aria-hidden="true" />
              )}
            </a>
            {!compact && external && (
              <a
                className="resource-record"
                href={detail}
                title="View saved resource"
                aria-label={`View saved resource: ${label}`}
              >
                <BookMarked size={16} aria-hidden="true" />
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
