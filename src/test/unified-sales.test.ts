import { it, expect, vi } from 'vitest';
import { salesTotals } from '../utils/salesTotals';
import { employeesRepository } from '../services/employeesRepository';
import { apiFetch } from '../services/apiClient';

vi.mock('../services/apiClient', () => ({apiFetch:vi.fn()}));

it('maps the personnel form and ignores server-managed fields', async () => {
  vi.mocked(apiFetch).mockResolvedValue({success:true,data:{id:'1',namaLengkap:'QA',nomorWa:null,ndaSigned:false}});
  const result = await employeesRepository.create({id:'ignored',nama_lengkap:'QA',nda_signed:false});
  expect(apiFetch).toHaveBeenCalledWith('/api/employees',{method:'POST',body:JSON.stringify({namaLengkap:'QA',ndaSigned:false})});
  expect(result.data).toEqual({id:'1',nama_lengkap:'QA',nomor_wa:'',nda_signed:false});
});

it('counts won revenue once and weights only open deals', () => {
  expect(salesTotals([
    {status:'won',stage:'closed-won',totalValue:151,probability:100},
    {status:'lost',stage:'closed-lost',totalValue:40,probability:20},
    {status:'open',stage:'proposal',totalValue:48,probability:50},
    {status:'open',stage:'negotiation',totalValue:78,probability:50},
    {status:'open',stage:'prospecting',totalValue:48,probability:25},
  ])).toEqual({totalRevenue:151,pipelineValue:174,upside:48,strongUpside:78,forecast:226,avgDealSize:151});
  expect(salesTotals([]).avgDealSize).toBe(0);
});
