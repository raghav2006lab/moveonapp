import type { RefundGateway } from './refunds.service';
import { gatewayAuth } from '../checkout/payment.gateway';

export class RazorpayRefunds implements RefundGateway {
  async refund({gatewayPaymentId,amount,refundId}:{gatewayPaymentId:string;amount:number;refundId:string}) {
    if (!/^pay_[a-zA-Z0-9]+$/.test(gatewayPaymentId)) throw new Error('Missing payment reference');
    const response = await fetch('https://api.razorpay.com/v1/payments/' + gatewayPaymentId + '/refund',{
      method:'POST', signal:AbortSignal.timeout(8000),
      headers:{ Authorization:gatewayAuth(), 'Content-Type':'application/json', 'X-Refund-Idempotency':refundId },
      body:JSON.stringify({amount,speed:'normal',receipt:refundId}),
    });
    if (!response.ok) throw new Error('Refund request failed');
    const result = await response.json() as {id:string;amount:number;payment_id:string;status:string;currency:string};
    if (!result.id || result.amount!==amount || result.payment_id!==gatewayPaymentId ||
        result.currency!=='INR' || !['pending','processed'].includes(result.status)) throw new Error('Unexpected refund response');
    return {gatewayRefundId:result.id};
  }
}
