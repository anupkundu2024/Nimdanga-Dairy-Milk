import React from 'react';
import { useLocation } from 'react-router-dom';
import { MilkEntry, MilkRecords } from './Collections.jsx';
import { Finance, Sales, Stock, Waste } from './Ledgers.jsx';
import { Rates } from './Rates.jsx';
import { Payments } from './Payments.jsx';
import { Reports } from './Reports.jsx';
import './operations.css';

const views = {
  '/add-milk': MilkEntry,
  '/records': MilkRecords,
  '/rates': Rates,
  '/stock': Stock,
  '/sales': Sales,
  '/waste': Waste,
  '/finance': Finance,
  '/payments': Payments,
  '/reports': Reports,
};
export default function Operations() {
  const { pathname } = useLocation();
  const Page = views[pathname];
  return Page ? (
    <div className="operations" key={pathname}>
      <Page />
    </div>
  ) : null;
}
