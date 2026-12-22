import { useState } from 'react';
import { Pagination } from '../../components/Pagination';
import { Spinner } from '../../components/Spinner';
import { useI18n } from '../../i18n/i18n';
import { useAdminUsers } from '../../lib/admin';
import styles from './Admin.module.css';

export default function AdminUsers() {
  const { t, date } = useI18n();
  const [page, setPage] = useState(0);
  const { data: pg } = useAdminUsers(page);

  return (
    <>
      <title>{`Admin – ${t('Customers')}`}</title>
      <h1 className="page-title">{t('Customers')}</h1>
      {!pg ? (
        <Spinner />
      ) : (
        <>
          <p className="muted small">{t('{n} accounts', { n: pg.totalElements })}</p>
          <div className={styles.tableWrap}>
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t('Name')}</th>
                  <th>{t('Email')}</th>
                  <th>{t('Role')}</th>
                  <th>{t('Joined')}</th>
                </tr>
              </thead>
              <tbody>
                {pg.content.map((u) => (
                  <tr key={u.id}>
                    <td>{u.id}</td>
                    <td>{u.name}</td>
                    <td>{u.email}</td>
                    <td>
                      <span className={`badge ${u.role === 'ADMIN' ? 'badge-SHIPPED' : ''}`}>
                        {t(u.role === 'ADMIN' ? 'Admin' : 'Customer')}
                      </span>
                    </td>
                    <td>{date(u.createdAt, 'short')}</td>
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
