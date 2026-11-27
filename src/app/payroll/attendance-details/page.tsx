'use client';

import React, { useState } from 'react';
import { Clock, Search, Filter, Calendar, CheckCircle2, AlertTriangle, ArrowUpDown } from 'lucide-react';

export default function AttendanceDetailsPage() {
  const [selectedDate, setSelectedDate] = useState('2026-11-27');
  const [selectedDept, setSelectedDept] = useState('All');
  const [searchCode, setSearchCode] = useState('');

  const attendanceRecords = [
    {
      id: '1',
      date: '27-Nov-2026',
      empCode: 'EMP-00101',
      empName: 'Md. Nazrul Islam',
      designation: 'Floor In-charge',
      department: 'Sewing',
      shift: 'General 8H',
      inTime: '07:55 AM',
      lateMin: 0,
      outTime: '05:05 PM',
      workingHours: 8.0,
      otHours: 1.0,
      earlyOut: false,
      status: 'P',
    },
    {
      id: '2',
      date: '27-Nov-2026',
      empCode: 'EMP-00102',
      empName: 'Md. Al-Amin',
      designation: 'Sewing Operator',
      department: 'Sewing',
      shift: 'General 8H',
      inTime: '08:15 AM',
      lateMin: 15,
      outTime: '07:00 PM',
      workingHours: 8.0,
      otHours: 2.5,
      earlyOut: false,
      status: 'L',
    },
    {
      id: '3',
      date: '27-Nov-2026',
      empCode: 'EMP-00105',
      empName: 'Nasima Akter',
      designation: 'Finishing Quality Inspector',
      department: 'Finishing',
      shift: 'General 8H',
      inTime: '07:58 AM',
      lateMin: 0,
      outTime: '05:00 PM',
      workingHours: 8.0,
      otHours: 0.0,
      earlyOut: false,
      status: 'P',
    },
    {
      id: '4',
      date: '27-Nov-2026',
      empCode: 'EMP-00108',
      empName: 'Abdul Karim',
      designation: 'Cutter Helper',
      department: 'Cutting',
      shift: 'General 8H',
      inTime: '-',
      lateMin: 0,
      outTime: '-',
      workingHours: 0.0,
      otHours: 0.0,
      earlyOut: false,
      status: 'A',
    },
  ];

  const filtered = attendanceRecords.filter((rec) => {
    const matchDept = selectedDept === 'All' || rec.department === selectedDept;
    const matchCode =
      !searchCode.trim() ||
      rec.empCode.toLowerCase().includes(searchCode.toLowerCase()) ||
      rec.empName.toLowerCase().includes(searchCode.toLowerCase());
    return matchDept && matchCode;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <div className="flex items-center space-x-2">
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">Daily Attendance Details Timecard</h1>
            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              Biometric Punch Engine
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Monitor real-time biometric card swipes, late arrival minutes, overtime hours, and floor punch status.
          </p>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
          />
          <select
            value={selectedDept}
            onChange={(e) => setSelectedDept(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="All">All Departments</option>
            <option value="Sewing">Sewing</option>
            <option value="Cutting">Cutting</option>
            <option value="Finishing">Finishing</option>
          </select>
          <div className="relative">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search Emp ID / Name..."
              value={searchCode}
              onChange={(e) => setSearchCode(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
        </div>
      </div>

      {/* Attendance Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Rostered</span>
          <p className="mt-1 text-lg font-black text-slate-800 dark:text-slate-100">{attendanceRecords.length} Active</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">Present Count (P)</span>
          <p className="mt-1 text-lg font-black text-emerald-600">
            {attendanceRecords.filter((r) => r.status === 'P' || r.status === 'L').length} Persons
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600">Late Arrivals (L)</span>
          <p className="mt-1 text-lg font-black text-amber-600">
            {attendanceRecords.filter((r) => r.status === 'L').length} Persons
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <span className="text-[10px] font-bold uppercase tracking-wider text-red-600">Absent Count (A)</span>
          <p className="mt-1 text-lg font-black text-red-600">
            {attendanceRecords.filter((r) => r.status === 'A').length} Persons
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">Total OT Accumulated</span>
          <p className="mt-1 text-lg font-black text-indigo-600">
            {attendanceRecords.reduce((acc, r) => acc + r.otHours, 0).toFixed(1)} Hours
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <th className="py-2.5 px-3">SL</th>
              <th className="py-2.5 px-3">Emp Code</th>
              <th className="py-2.5 px-3">Employee Name</th>
              <th className="py-2.5 px-3">Designation & Dept</th>
              <th className="py-2.5 px-3 font-mono">Shift</th>
              <th className="py-2.5 px-3 font-mono">In Time</th>
              <th className="py-2.5 px-3 text-center">Late (Min)</th>
              <th className="py-2.5 px-3 font-mono">Out Time</th>
              <th className="py-2.5 px-3 text-right">Work Hours</th>
              <th className="py-2.5 px-3 text-right font-bold text-indigo-600">OT (Hrs)</th>
              <th className="py-2.5 px-3 text-center">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((r, idx) => (
              <tr key={r.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                <td className="py-2.5 px-3 font-mono text-slate-400">{idx + 1}</td>
                <td className="py-2.5 px-3 font-mono font-bold text-blue-600 dark:text-blue-400">{r.empCode}</td>
                <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">{r.empName}</td>
                <td className="py-2.5 px-3">
                  <div>{r.designation}</div>
                  <div className="text-[10px] text-slate-400">{r.department}</div>
                </td>
                <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">{r.shift}</td>
                <td className="py-2.5 px-3 font-mono font-medium">{r.inTime}</td>
                <td className="py-2.5 px-3 text-center font-mono font-bold text-amber-600">
                  {r.lateMin > 0 ? `${r.lateMin}m` : '-'}
                </td>
                <td className="py-2.5 px-3 font-mono font-medium">{r.outTime}</td>
                <td className="py-2.5 px-3 text-right font-mono">{r.workingHours.toFixed(1)}h</td>
                <td className="py-2.5 px-3 text-right font-mono font-bold text-indigo-600">{r.otHours.toFixed(1)}h</td>
                <td className="py-2.5 px-3 text-center">
                  <span
                    className={`rounded px-2.5 py-0.5 text-[10px] font-black ${
                      r.status === 'P'
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : r.status === 'L'
                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                    }`}
                  >
                    {r.status === 'P' ? 'PRESENT' : r.status === 'L' ? 'LATE' : 'ABSENT'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
