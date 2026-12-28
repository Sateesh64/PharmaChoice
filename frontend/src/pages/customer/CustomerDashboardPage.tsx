import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { EmptyState } from '../../components/common/EmptyState';
import { IconTile, type IconName, type IconTone } from '../../components/common/Icon';
import { QueryState } from '../../components/common/QueryState';
import { MedicineSearchBox } from '../../components/customer/MedicineSearchBox';
import { RequestCard } from '../../components/customer/RequestCard';
import { getCategories, getRequests } from '../../services/customer.service';

/** For the categories that come with the website. One that an administrator adds gets a general drawing. */
const pictures: Record<string, [IconName, IconTone]> = {
  'pain-and-fever': ['fever', 'aqua'],
  'cold-and-allergy': ['allergy', 'sky'],
  'stomach-care': ['stomach', 'leaf'],
  diabetes: ['diabetes', 'violet'],
  'heart-and-blood-pressure': ['heart', 'rose'],
  antibiotics: ['antibiotics', 'mint'],
  vitamins: ['vitamins', 'leaf'],
  'first-aid': ['firstAid', 'aqua'],
};

export function CustomerDashboardPage() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const active = useQuery({ queryKey: ['requests', 'active', 'first'], queryFn: ({ signal }) => getRequests({ status: 'active', limit: 3 }, signal) });
  const categories = useQuery({ queryKey: ['categories'], queryFn: ({ signal }) => getCategories(signal), staleTime: Infinity });
  const search = (event: FormEvent) => {
    event.preventDefault();
    void navigate(`/customer/medicines?q=${encodeURIComponent(q.trim())}`);
  };
  return (
    <>
      <section data-wide className="flex flex-col gap-5 rounded-3xl bg-deep p-5 text-white sm:p-8 lg:p-10">
        <div className="flex flex-col gap-1.5">
          <h1 className="page-title">What do you need?</h1>
          <p className="text-white/85">Find a medicine, or send a photo of your prescription with your list.</p>
        </div>
        <form role="search" onSubmit={search} className="flex max-w-3xl flex-wrap items-end gap-2.5 sm:flex-nowrap">
          <MedicineSearchBox value={q} onChange={setQ} />
          <button type="submit" className="min-h-11.5 cursor-pointer rounded-xl bg-accent px-6 font-bold text-deep transition-colors hover:bg-brand-soft max-sm:w-full">
            Search
          </button>
        </form>
      </section>

      <div className="grid gap-7 pt-3 lg:grid-cols-[3fr_2fr] lg:items-start lg:gap-8">
        <section className="flex flex-col gap-3">
          <h2 className="section-title text-xl">Browse by category</h2>
          <QueryState query={categories} label="Loading categories">
            {(list) => (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {list.map((category) => {
                  const [icon, tone] = pictures[category.slug] ?? ['capsule', 'mint'];
                  return (
                    <li key={category.slug}>
                      <Link to={`/customer/medicines?category=${category.slug}`} className="flex h-full flex-col gap-3 panel p-4 font-semibold panel-link">
                        <IconTile name={icon} tone={tone} />
                        {category.name}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </QueryState>
        </section>

        <section className="flex flex-col gap-3 max-lg:order-first">
          <div className="flex items-center justify-between gap-3 lg:h-7">
            <h2 className="section-title text-xl">In progress</h2>
            <Link to="/customer/requests" className="flex min-h-11 items-center text-link">
              All orders
            </Link>
          </div>
          <QueryState query={active} label="Loading your orders">
            {({ items }) =>
              items.length ? items.map((request) => <RequestCard key={request.id} request={request} />) : <EmptyState icon="orders">Nothing in progress.</EmptyState>
            }
          </QueryState>
        </section>
      </div>
    </>
  );
}
