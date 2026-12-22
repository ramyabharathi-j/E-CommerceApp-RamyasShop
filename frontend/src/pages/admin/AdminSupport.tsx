import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Pagination } from '../../components/Pagination';
import { Spinner } from '../../components/Spinner';
import { useI18n } from '../../i18n/i18n';
import { ADMIN_KEY, useSupportTickets } from '../../lib/admin';
import { api, errorMessage } from '../../lib/api';
import type { SupportTicket } from '../../lib/models';
import { toast } from '../../lib/toast';
import styles from './Admin.module.css';

/** Requests the shopping assistant handed to a person: reply to the customer by email, then close the ticket. */
export default function AdminSupport() {
  const { t, date } = useI18n();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<SupportTicket['status']>('OPEN');
  const [page, setPage] = useState(0);
  const [busyId, setBusyId] = useState<number | null>(null);
  const { data: pg } = useSupportTickets(status, page);

  const choose = (s: SupportTicket['status']) => {
    setStatus(s);
    setPage(0);
  };

  const close = async (ticket: SupportTicket) => {
    setBusyId(ticket.id);
    try {
      await api.post(`/admin/support-tickets/${ticket.id}/close`);
      toast.success(t('Ticket #{id} closed', { id: ticket.id }));
      void queryClient.invalidateQueries({ queryKey: [...ADMIN_KEY, 'support-tickets'] });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <title>{`Admin – ${t('Support')}`}</title>
      <h1 className="page-title">{t('Support')}</h1>
      <p className="muted small">
        {t(
          'Requests the shopping assistant passed to the team. Reply to the customer by email, then close the ticket.',
        )}
      </p>
      <div className={styles.tabs} role="group" aria-label={t('Status')}>
        {(['OPEN', 'CLOSED'] as const).map((s) => (
          <button
            key={s}
            type="button"
            className={status === s ? styles.on : undefined}
            aria-pressed={status === s}
            onClick={() => choose(s)}
          >
            {t(s === 'OPEN' ? 'Open' : 'Closed')}
          </button>
        ))}
      </div>

      {!pg ? (
        <Spinner />
      ) : pg.content.length === 0 ? (
        <p className="muted">{t(status === 'OPEN' ? 'No open tickets.' : 'No closed tickets.')}</p>
      ) : (
        <>
          <div className={styles.tableWrap}>
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t('Received')}</th>
                  <th>{t('Customer')}</th>
                  <th>{t('Order')}</th>
                  <th>{t('Request')}</th>
                  <th aria-label={t('Actions')} />
                </tr>
              </thead>
              <tbody>
                {pg.content.map((ticket) => (
                  <tr key={ticket.id}>
                    <td>{ticket.id}</td>
                    <td>{date(ticket.createdAt, 'dateTime')}</td>
                    <td>
                      {ticket.customerName}
                      <br />
                      <a href={`mailto:${ticket.customerEmail}?subject=${encodeURIComponent(ticket.subject)}`}>
                        {ticket.customerEmail}
                      </a>
                    </td>
                    <td>{ticket.orderNumber ? <Link to="/admin/orders">{ticket.orderNumber}</Link> : '–'}</td>
                    <td>
                      <b>{ticket.subject}</b>
                      <p className="small" style={{ whiteSpace: 'pre-wrap', margin: '4px 0 0' }}>
                        {ticket.message}
                      </p>
                    </td>
                    <td>
                      {ticket.status === 'OPEN' ? (
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={busyId === ticket.id}
                          onClick={() => void close(ticket)}
                        >
                          {t('Close ticket')}
                        </button>
                      ) : (
                        ticket.closedAt && <span className="muted small">{date(ticket.closedAt, 'short')}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={pg.page} totalPages={pg.totalPages} onPageChange={setPage} />
        </>
      )}
    </>
  );
}
