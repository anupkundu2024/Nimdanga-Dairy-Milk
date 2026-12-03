// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Payments } from './Payments.jsx';
import { MilkEntry } from './Collections.jsx';
import { Reports } from './Reports.jsx';
import { csvValue, saveFile } from './exports.js';
import { today } from './data.js';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  auth: {},
}));
vi.mock('../api.js', () => ({
  api: { get: mocks.get, post: mocks.post, patch: mocks.patch },
}));
vi.mock('../auth.jsx', () => ({ useAuth: () => mocks.auth }));
const member = {
  _id: '012345678901234567890123',
  name: 'Sample Farmer',
  memberCode: 'ND-0001',
};
const statement = {
  id: 'sample-cycle',
  memberName: member.name,
  memberCode: member.memberCode,
  memberId: member._id,
  start: today(),
  end: today(),
  date: today(),
  quantity: 2,
  amount: 80,
  payable: 80,
  previousDue: 0,
  paid: 0,
  credits: 0,
  deductions: 0,
  morning: 2,
  evening: 0,
  due: 80,
  status: 'Unpaid',
  closed: false,
};
const ok = (data) => Promise.resolve({ data });
beforeEach(() => {
  mocks.get.mockReset();
  mocks.post.mockReset();
  mocks.patch.mockReset();
  mocks.auth.user = { id: 'actor', role: 'admin' };
  mocks.auth.settings = {};
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  mocks.get.mockImplementation((path) =>
    ok(
      path === '/members'
        ? [member]
        : path === '/statements'
          ? [statement]
          : [],
    ),
  );
});
afterEach(cleanup);
describe('Daily dairy workflows', () => {
  it('requires the admin to review a partial payment and opens the issued receipt', async () => {
    mocks.post.mockResolvedValue({
      data: {
        ...statement,
        reference: 'P-sample',
        amount: 25,
        method: 'Cash',
        due: 55,
      },
    });
    render(
      <MemoryRouter>
        <Payments />
      </MemoryRouter>,
    );
    await screen.findByText(member.name);
    fireEvent.click(screen.getByRole('button', { name: 'Make payment' }));
    const modal = screen.getByRole('dialog');
    fireEvent.change(within(modal).getByLabelText('Member'), {
      target: { value: member._id },
    });
    await within(modal).findByRole('button', { name: 'Use full amount' });
    fireEvent.change(within(modal).getByLabelText('Amount paid (₹)'), {
      target: { value: '25' },
    });
    fireEvent.click(
      within(modal).getByRole('button', { name: 'Review payment' }),
    );
    const confirm = await within(modal).findByRole('button', {
      name: 'Confirm payment',
    });
    expect(mocks.post).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    await screen.findByText('P-sample');
    expect(mocks.post).toHaveBeenCalledWith(
      '/payments',
      expect.objectContaining({
        memberId: member._id,
        amount: '25',
        method: 'Cash',
      }),
      expect.objectContaining({
        headers: { 'Idempotency-Key': expect.any(String) },
      }),
    );
  });
  it('shows the member’s statement without administration controls or a directory request', async () => {
    mocks.auth.user = { role: 'member', memberId: member._id };
    render(
      <MemoryRouter>
        <Payments />
      </MemoryRouter>,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'View statement' }),
    );
    expect(await screen.findByText(member.memberCode)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Make payment' })).toBeNull();
    expect(mocks.get.mock.calls.some(([path]) => path === '/members')).toBe(
      false,
    );
  });
  it('uses the displayed rule when saving an admin correction', async () => {
    const record = {
      id: 'sample-delivery',
      memberId: member._id,
      memberName: member.name,
      date: today(),
      shift: 'morning',
      quantity: 2,
      fat: 4,
    };
    mocks.post.mockImplementation((path) =>
      path === '/collections/quote'
        ? ok({ rate: 40, amount: 80, ruleId: 'historical-rule' })
        : ok({}),
    );
    mocks.patch.mockResolvedValue({ data: {} });
    render(
      <MemoryRouter
        initialEntries={[{ pathname: '/add-milk', state: { record } }]}
      >
        <Routes>
          <Route path="/add-milk" element={<MilkEntry />} />
          <Route path="/records" element={<div>Saved list</div>} />
        </Routes>
      </MemoryRouter>,
    );
    const reason = await screen.findByLabelText('Reason for this change');
    fireEvent.change(reason, {
      target: { value: 'Correct quantity from the collection notebook' },
    });
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Save correction' }).disabled,
      ).toBe(false),
    );
    expect(mocks.post.mock.calls.at(-1)[1].recordId).toBe(record.id);
    fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));
    await screen.findByText('Saved list');
    expect(mocks.patch.mock.calls[0][1].expectedRuleId).toBe('historical-rule');
  });
  it('renders financial reports from the selected API period', async () => {
    mocks.get.mockImplementation((path) =>
      ok(
        path === '/summary'
          ? { sales: 240, expenses: 10, costOfSales: 125.5, profit: 104.5 }
          : [],
      ),
    );
    render(<Reports />);
    fireEvent.change(screen.getByLabelText('Report'), {
      target: { value: 'profit' },
    });
    fireEvent.change(screen.getByLabelText('Period'), {
      target: { value: 'month' },
    });
    expect(await screen.findByText('Estimated net profit / loss')).toBeTruthy();
    expect(screen.getByText('₹104.50')).toBeTruthy();
    expect(
      mocks.get.mock.calls.filter(([p]) => p === '/summary').at(-1)[1].params
        .from,
    ).toBe(today().slice(0, 7) + '-01');
  });
  it('quotes CSV data, escaping formulas in member and buyer names', () => {
    expect(csvValue('=SUM(A1)')).toBe('"\'=SUM(A1)"');
    expect(csvValue('name, "sample"')).toBe('"name, ""sample"""');
    expect(csvValue(-2.5)).toBe('"-2.5"');
  });
});

describe('Downloadable files', () => {
  it('produces an Excel workbook with numeric values and a PDF document', async () => {
    const downloads = [];
    const createURL = URL.createObjectURL;
    URL.createObjectURL = (blob) => {
      downloads.push(blob);
      return 'blob:receipt';
    };
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    const bytes = (blob) =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result));
        reader.onerror = reject;
        reader.readAsArrayBuffer(blob);
      });
    try {
      await saveFile(
        'xlsx',
        {},
        'Sample report',
        ['Amount'],
        [[45.5]],
        ['0.00'],
      );
      const ExcelJS = (await import('exceljs')).default;
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(await bytes(downloads[0]));
      expect(book.worksheets[0].getCell('A2').value).toBe(45.5);
      await saveFile(
        'pdf',
        {},
        'Sample receipt',
        ['Detail', 'Value'],
        [['Milk amount', '₹45.50']],
      );
      expect(
        new TextDecoder().decode((await bytes(downloads[1])).slice(0, 4)),
      ).toBe('%PDF');
    } finally {
      if (createURL) URL.createObjectURL = createURL;
      else delete URL.createObjectURL;
      click.mockRestore();
    }
  });
});
