// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Directory from '../Directory';
import { api, setCsrf } from '../api';
import { useAuth } from '../auth';

vi.mock('../api', async () => {
  const real = await vi.importActual('../api');
  return {
    ...real,
    api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
    setCsrf: vi.fn(),
  };
});
vi.mock('../auth', () => ({ useAuth: vi.fn() }));

const tina = {
  _id: 'abc',
  name: 'Tina Das',
  memberCode: 'ND-0001',
  status: 'Active',
  mobile: '9000000000',
  joinedOn: '2026-11-01',
  userId: 'user1',
};
const mina = {
  ...tina,
  _id: 'def',
  name: 'Mina Roy',
  memberCode: 'ND-0002',
  status: 'Inactive',
};
function open(path) {
  return render(
    <MemoryRouter
      initialEntries={[path]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <Directory />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  useAuth.mockReturnValue({
    user: { role: 'admin' },
    settings: {},
    loadSettings: vi.fn(),
  });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Member directory', () => {
  it('filters by status and searches the displayed members', async () => {
    api.get.mockResolvedValue({ data: [tina, mina] });
    open('/members');
    await screen.findByRole('button', { name: 'Tina Das' });
    fireEvent.change(screen.getByLabelText('Filter by status'), {
      target: { value: 'Inactive' },
    });
    expect(screen.queryByRole('button', { name: 'Tina Das' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Mina Roy' })).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'Tina' },
    });
    expect(screen.getByText('No accounts match these filters.')).toBeTruthy();
  });
  it('restricts staff to read-only membership details', async () => {
    useAuth.mockReturnValue({ user: { role: 'staff' } });
    api.get.mockResolvedValue({ data: [tina] });
    open('/members?new=1');
    fireEvent.click(await screen.findByRole('button', { name: 'Tina Das' }));
    expect(screen.getByText('Joining date')).toBeTruthy();
    expect(screen.queryByText('Payment details')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit member' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Create reset code' }),
    ).toBeNull();
  });
  it('creates an individual member and can issue a reset code', async () => {
    let list = [];
    api.get.mockImplementation(async () => ({ data: list }));
    api.post.mockImplementation(async (path) => {
      if (path === '/members') {
        list = [tina];
        return { data: tina };
      }
      return {
        data: { token: 'private-code', expiresAt: '2026-12-01T08:30:00Z' },
      };
    });
    open('/members?new=1');
    fireEvent.change(screen.getByLabelText('Full name'), {
      target: { value: tina.name },
    });
    fireEvent.change(screen.getByLabelText('Mobile number'), {
      target: { value: tina.mobile },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add member' }));
    await screen.findByText('Member added.');
    expect(api.post).toHaveBeenCalledWith(
      '/members',
      expect.objectContaining({ name: tina.name, mobile: tina.mobile }),
    );
    expect(api.post.mock.calls[0][1]).not.toHaveProperty('password');
    fireEvent.click(screen.getByRole('button', { name: 'Create reset code' }));
    await screen.findByDisplayValue('private-code');
    expect(api.post).toHaveBeenCalledWith('/users/user1/reset-token');
  });
  it('invalidates an import preview after an edit and confirms the exact CSV', async () => {
    const csv = 'name,mobile\nTina Das,9000000000';
    api.get.mockResolvedValue({ data: [] });
    api.post.mockResolvedValue({
      data: { rows: [{ line: 2, ...tina, errors: [] }], total: 1, valid: true },
    });
    open('/members?import=1');
    const input = screen.getByLabelText('CSV contents');
    fireEvent.change(input, { target: { value: csv } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview members' }));
    await screen.findByRole('button', { name: 'Import members' });
    fireEvent.change(input, { target: { value: csv + ' ' } });
    expect(screen.queryByRole('button', { name: 'Import members' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Preview members' }));
    const save = await screen.findByRole('button', { name: 'Import members' });
    api.post.mockResolvedValueOnce({ data: { count: 1 } });
    fireEvent.click(save);
    await screen.findByText('1 member imported.');
    expect(api.post).toHaveBeenCalledWith('/members/import', {
      csv: csv + ' ',
    });
  });
});

describe('Account settings', () => {
  it('changes a password and installs the fresh session CSRF token', async () => {
    api.get.mockResolvedValue({
      data: {
        user: { name: 'Owner', role: 'admin', login: 'owner' },
        member: null,
      },
    });
    api.post.mockResolvedValue({ data: { csrfToken: 'rotated' } });
    open('/profile');
    await screen.findByRole('heading', { name: 'Owner' });
    fireEvent.change(screen.getByLabelText('Current password'), {
      target: { value: 'old-password' },
    });
    fireEvent.change(screen.getByLabelText('New password', { exact: true }), {
      target: { value: 'a-new-password' },
    });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'a-new-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    await screen.findByText('Your password has been changed.');
    expect(setCsrf).toHaveBeenCalledWith('rotated');
    expect(api.post).toHaveBeenCalledWith('/auth/change-password', {
      currentPassword: 'old-password',
      newPassword: 'a-new-password',
    });
  });
  it('submits only changed society settings', async () => {
    const loadSettings = vi.fn().mockResolvedValue({});
    useAuth.mockReturnValue({
      user: { role: 'admin' },
      settings: {
        societyName: 'Example Society',
        address: 'Example address',
        logo: '',
        receiptFooter: '',
        phone: '',
      },
      loadSettings,
    });
    api.patch.mockResolvedValue({ data: {} });
    open('/settings');
    fireEvent.change(screen.getByLabelText('Society name'), {
      target: { value: 'Society of Nimdanga' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(loadSettings).toHaveBeenCalled());
    expect(api.patch).toHaveBeenCalledWith('/settings', {
      societyName: 'Society of Nimdanga',
    });
  });

  it('loads the latest payment cycle before scheduling a new length', async () => {
    const boundary = '2027-01-01';
    const settings = {
      cycleInUse: true,
      cycleStart: '2026-12-02',
      cycleDays: 10,
      cycleEditStart: boundary,
      cycleEditDays: 10,
      activeCycleDays: 10,
      inactivityDays: 30,
      enableSnf: false,
      enableMilkType: false,
    };
    api.get.mockResolvedValueOnce({ data: settings });
    api.patch.mockResolvedValue({
      data: {
        ...settings,
        cycleEditDays: 7,
        cycleSchedule: [{ cycleStart: boundary, cycleDays: 7 }],
      },
    });
    open('/settings');
    fireEvent.click(
      screen.getByRole('button', { name: 'Collection and payments' }),
    );
    const date = await screen.findByLabelText(
      'Start date for new cycle length',
    );
    expect(date.value).toBe(boundary);
    fireEvent.change(screen.getByLabelText('Days per payment cycle'), {
      target: { value: '7' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(
      await screen.findByText('01/01/2027 · 7 days per cycle'),
    ).toBeTruthy();
    expect(api.patch).toHaveBeenCalledWith('/settings', {
      cycleStart: boundary,
      cycleDays: 7,
    });
  });
});
