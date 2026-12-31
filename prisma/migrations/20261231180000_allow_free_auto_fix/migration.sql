-- Every run costs something, except the repair that the builder does by itself after a fresh build crashed.
ALTER TABLE "CreditReservation" DROP CONSTRAINT "CreditReservation_cost_positive";
ALTER TABLE "CreditReservation" ADD CONSTRAINT "CreditReservation_cost_positive"
    CHECK ("cost" > 0 OR ("cost" = 0 AND "action" = 'auto_fix'));
