import sql from 'mssql';

type Rate = { WorkRateId: string; WorkTypeId: string; Name: string; RateAmount: string; Unit: string };

export async function resolveRate(transaction: sql.Transaction, rateId: string, date: string) {
  const request = new sql.Request(transaction);
  request.input('rateId', sql.UniqueIdentifier, rateId);
  request.input('workDate', sql.Date, date);
  const result = await request.query<Rate>(
    'SELECT r.WorkRateId,r.WorkTypeId,w.Name,CONVERT(varchar(30),r.RateAmount) AS RateAmount,r.Unit ' +
    'FROM StaffPay.WorkRates r WITH (HOLDLOCK) JOIN StaffPay.WorkTypes w WITH (HOLDLOCK) ON w.WorkTypeId=r.WorkTypeId ' +
    'WHERE r.WorkRateId=@rateId AND r.IsActive=1 AND w.IsActive=1 AND r.EffectiveFrom<=@workDate ' +
    'AND (r.EffectiveTo IS NULL OR r.EffectiveTo>=@workDate)');
  const rate = result.recordset[0];
  return rate ? { rateId: rate.WorkRateId, typeId: rate.WorkTypeId, name: rate.Name, amount: rate.RateAmount, unit: rate.Unit } : null;
}
