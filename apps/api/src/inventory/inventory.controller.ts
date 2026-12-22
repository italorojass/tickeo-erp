import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { InventoryService } from './inventory.service';
import { StockService } from './stock.service';
import { AdjustDto, QuickReceiveDto, TransferDto } from './dto';
import { PaginationDto } from '../common/dto/pagination.dto';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CurrentUser, type AuthUser } from '../common/decorators/current-user.decorator';

@ApiTags('inventario')
@Controller('stock')
export class InventoryController {
  constructor(
    private readonly inventory: InventoryService,
    private readonly stock: StockService,
  ) {}

  @Get()
  @RequirePermissions('stock:read')
  levels(
    @CurrentUser('tenantId') tenantId: string,
    @Query() p: PaginationDto,
    @Query('locationId') locationId?: string,
  ) {
    return this.inventory.levels(tenantId, locationId, p.page, p.pageSize, p.q);
  }

  @Get('low')
  @RequirePermissions('stock:read')
  @ApiOperation({ summary: 'Productos bajo el stock mínimo' })
  low(@CurrentUser('tenantId') tenantId: string, @Query('locationId') locationId?: string) {
    return this.inventory.lowStock(tenantId, locationId);
  }

  @Get('movements')
  @RequirePermissions('stock:read')
  movements(
    @CurrentUser('tenantId') tenantId: string,
    @Query() p: PaginationDto,
    @Query('variantId') variantId?: string,
    @Query('locationId') locationId?: string,
  ) {
    return this.inventory.movements(tenantId, variantId, locationId, p.page, p.pageSize);
  }

  @Get('valuation')
  @RequirePermissions('report:read')
  valuation(@CurrentUser('tenantId') tenantId: string) {
    return this.inventory.valuation(tenantId);
  }

  @Get('integrity')
  @RequirePermissions('report:read')
  @ApiOperation({ summary: 'Comprueba que los saldos cuadren con el libro de movimientos' })
  integrity(@CurrentUser('tenantId') tenantId: string) {
    return this.stock.verifyIntegrity(tenantId);
  }

  @Post('receive')
  @RequirePermissions('stock:receive')
  receive(@CurrentUser() user: AuthUser, @Body() dto: QuickReceiveDto) {
    return this.inventory.receive(user.tenantId, user.userId, dto);
  }

  @Post('adjust')
  @RequirePermissions('stock:adjust')
  @ApiOperation({ summary: 'Ajuste o merma. Solo administración: el cajero recibe 403.' })
  adjust(@CurrentUser() user: AuthUser, @Body() dto: AdjustDto) {
    return this.inventory.adjust(user.tenantId, user.userId, dto);
  }

  @Post('transfer')
  @RequirePermissions('stock:transfer')
  transfer(@CurrentUser() user: AuthUser, @Body() dto: TransferDto) {
    return this.inventory.transfer(user.tenantId, user.userId, dto);
  }
}
